// La cible de Novalemo (19 déc. 2026). Louis : « le but de Novalemo c'est que tout soit automatisé, moi j'interviens
// pas ; il faut pas que je paie plus de 30 € d'IA ».
// Ce qu'on a appris : du 4 au 24 novembre, la prospection par email n'a touché que des entreprises qui avaient déjà un
// site (51 sur 51 : une entreprise sans site ne publie presque jamais d'adresse email). Résultat : 5 réponses, toutes
// négatives, et aucune vente. Les vraies cibles, les entreprises sans site ou avec juste un Facebook, ont toutes un
// téléphone, et la plupart un portable publié sur leur fiche Google. Le canal qui les touche sans humain, c'est le SMS.
// Ce module dit, sans IA et sans humain, qui peut recevoir un SMS de Novalemo, dans quel ordre, et qui jamais. Il ne
// contacte personne : l'envoi arrive avec le canal SMS.
// Le cadre (CNIL) : un professionnel peut être prospecté par voie électronique s'il en est informé et peut s'y
// opposer, à propos de son métier ; un particulier doit avoir dit oui avant. D'où : des entreprises seulement, un
// portable publié comme numéro de l'entreprise, et jamais de nouveau message à quelqu'un qui a dit stop.
'use strict';
const { NOVALEMO } = require('./config');
const { majFraiche } = require('./db');

const JOUR = 86400000;
const iso = function (t) { return new Date(t == null ? Date.now() : t).toISOString(); };
const temps = function (s) { const t = s ? Date.parse(s) : NaN; return isNaN(t) ? 0 : t; };

// le besoin, d'après l'état de son site (lib/jobs/enrichir.js). « Site qui date » n'est pas une cible du SMS : ces
// entreprises-là ont reçu nos emails en novembre et n'en voulaient pas ; elles ne reviennent que si elles ont regardé
// leur aperçu (la chaleur)
const BESOINS = {
  aucun: { points: 40, nom: 'Pas de site' },
  reseau: { points: 34, nom: 'Juste les réseaux' },
  erreur: { points: 26, nom: 'Site en panne' },
  vide: { points: 24, nom: 'Site vide' },
  construction: { points: 24, nom: 'Site en construction' },
  parking: { points: 22, nom: 'Nom de domaine sans site' },
  douteux: { points: 6, nom: 'Site qui date' }
};
const BESOINS_SMS = ['aucun', 'reseau', 'erreur', 'vide', 'construction', 'parking'];
// des lieux que la recherche Google Maps ramène parfois avec un métier (un point de vue classé « paysagiste ») : ce ne
// sont pas des entreprises, ou pas des clients à 99 € (administrations, associations, grandes surfaces). Le type Google
// exact : « Jardin » ou « Jardinerie » sont souvent de vrais artisans (espaces verts), on les garde
const PAS_UNE_ENTREPRISE = /^(point de vue|attraction touristique|parc|plage|jardin botanique|jardin public|église|lieu de culte|mairie|monument|musée|site historique|aire de pique-nique|parking|arrêt de bus|cimetière|randonnée|sentier|cascade|réserve naturelle|association ou organisation|organisme public|administration|administration locale|bureau de poste|supermarché|hypermarché|centre commercial|école|collège|lycée|université|hôpital)$/i;
// les métiers qui signent le plus chez Studio Novalem (services techniques, B2B ou mixtes) : un petit coup de pouce
const METIERS_FORTS = ['climatisation', 'pisciniste', 'nettoyage professionnel', 'panneaux solaires', 'menuiserie aluminium', 'entreprise de sécurité', 'électricien', 'plombier'];
// fin de partie : plus aucun message
const FINS = ['stop', 'perdu', 'ecarte', 'client'];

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
// un portable (le seul numéro qui reçoit un SMS)
function portable(e) { return /^\+(596(696|697)|590(690|691)|594694|262(692|693)|33[67])/.test(e || ''); }
function telLisible(e) {
  if (!e) return '';
  const m = e.match(/^\+(596|590|594|262)(\d{9})$/);
  if (m) return ('0' + m[2]).replace(/^(\d{4})(\d{2})(\d{2})(\d{2})$/, '$1 $2 $3 $4');
  const f = e.match(/^\+33(\d{9})$/);
  if (f) return ('0' + f[1]).replace(/(\d{2})(?=\d)/g, '$1 ');
  return e;
}

/* ── le classement ── */
// la chaleur : il a regardé son aperçu, le paiement, ou il a dit qu'il était intéressé
function chaleur(l, maintenant) {
  const d = l.data || {}, v = d.vues || {}, i = d.interet || {};
  let c = 0;
  if (v.n) c += 60 + 8 * (Math.min(v.n, 4) - 1);
  if (i.niveau) c += 70 + 10 * i.niveau;
  if (l.status === 'interesse') c += 90;
  const dernier = Math.max(temps(v.dernier_le), temps(i.dernier_le));
  if (dernier && (maintenant || Date.now()) - dernier < 2 * JOUR) c += 50;
  return c;
}
// le besoin, la vie de l'entreprise (ses avis Google), sa note, un portable, son métier, des horaires publiés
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
// pourquoi il ne recevra pas de SMS (null : il peut en recevoir un)
function raisonExclu(l, maintenant) {
  if (FINS.indexOf(l.status) >= 0) return l.status;
  if (l.island && NOVALEMO.iles.indexOf(l.island) < 0) return 'hors zone';
  const tel = telE164(l.phone);
  if (!tel) return 'pas de téléphone';
  if (!portable(tel)) return 'pas de portable';
  const g = (l.data && l.data.google) || {};
  if (g.type && PAS_UNE_ENTREPRISE.test(String(g.type).trim())) return 'pas une entreprise (' + g.type + ')';
  const s = (l.data && l.data.sms) || {};
  if (s.stop) return 'a refusé les SMS';
  if (s.envoye_le) return 'déjà contacté par SMS';
  const chaud = chaleur(l, maintenant) > 0;
  if (BESOINS_SMS.indexOf(l.site_state) < 0 && !chaud) return l.site_state === 'douteux' ? 'son site date seulement' : 'a déjà un site';
  // il a déjà répondu, ou reçu trois ou quatre emails sans rien dire : on n'insiste pas, sauf s'il a regardé son aperçu
  if (l.status === 'repondu' && !chaud) return 'a déjà répondu';
  if (['contacte', 'relance'].indexOf(l.status) >= 0 && !chaud) return 'déjà relancé par email';
  return null;
}

/* ── la sélection ── */
const CHAMPS = 'id,name,sector,commune,island,phone,email,website,site_state,status,site_id,apercu_etat,google:data->google,vues:data->vues,interet:data->interet,sms:data->sms';
// les champs JSON lus à part (data->x) remis dans data, comme la fiche complète
function remonter(r) {
  const data = r.data || { google: r.google || undefined, vues: r.vues || undefined, interet: r.interet || undefined, sms: r.sms || undefined };
  const l = Object.assign({}, r, { data: data });
  ['google', 'vues', 'interet', 'sms'].forEach(function (k) { delete l[k]; });
  return l;
}
// qui peut recevoir un SMS, du plus prometteur au moins prometteur ; et pourquoi les autres non
async function selection(db, o) {
  o = o || {};
  const t = o.maintenant || Date.now();
  const leads = (await db.select('hq_leads', { select: CHAMPS, limit: 8000 })).map(remonter);
  const ids = leads.filter(function (l) { return l.site_id; }).map(function (l) { return l.site_id; });
  const sites = ids.length ? await db.select('hq_sites', { in: { id: ids }, select: 'id,lead_id,status,url_apercu', limit: 8000 }) : [];
  const parId = {};
  sites.forEach(function (s) { parId[s.id] = s; });
  const raisons = {}, gardes = [];
  leads.forEach(function (l) {
    const r = raisonExclu(l, t);
    if (r) { const k = r.replace(/\s*\(.*\)$/, ''); raisons[k] = (raisons[k] || 0) + 1; return; }
    gardes.push({ l: l, s: l.site_id ? parId[l.site_id] || null : null });
  });
  gardes.sort(function (p, q) { return (score(q.l, q.s, t) - score(p.l, p.s, t)) || (p.l.id - q.l.id); });
  const lim = Math.max(1, Math.min(1000, Number(o.limite) || 200));
  return {
    total: gardes.length, raisons: raisons,
    rows: gardes.slice(0, lim).map(function (x) {
      const l = x.l, g = (l.data && l.data.google) || {}, tel = telE164(l.phone);
      return {
        id: l.id, nom: l.name, metier: l.sector || g.type || '', commune: l.commune || '', tel: tel, tel_lisible: telLisible(tel),
        besoin: (BESOINS[l.site_state] || { nom: 'A déjà un site' }).nom, avis: Number(g.avis) || 0, note: Number(g.note) || null,
        chaud: chaleur(l, t) > 0, score: score(l, x.s, t),
        apercu: x.s && x.s.status === 'apercu' && x.s.url_apercu ? 'pret' : x.s && x.s.status === 'expire' ? 'expire' : l.apercu_etat === 'demande' || l.apercu_etat === 'en_cours' ? 'fabrication' : 'aucun'
      };
    })
  };
}

/* ── l'aperçu à la demande ── */
// le sien s'il est en ligne ; un aperçu expiré revient au même lien (republié dans le quart d'heure) ; sinon Noé le
// fabrique au prochain passage, même fabrication coupée (lib/runtime.js : seulement les aperçus demandés). Rien ne se
// fabrique d'avance pour personne : seulement pour les entreprises qu'on va vraiment contacter
async function demander(db, id, par) {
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
    const n = await majFraiche(db, 'hq_sites', ex.id, function (f) { return f.status !== 'expire' ? null : { status: 'apercu', published_at: t, stripe: Object.assign({}, f.stripe || {}, { lien: null, url: null }), data: Object.assign({}, f.data || {}, { revecu: t, revecu_par: par || 'sms' }) }; });
    if (n) {
      await db.update('hq_leads', { apercu_etat: 'publie', apercu_url: n.url_apercu, site_id: n.id, updated_at: t }, { eq: { id: l.id } });
      await require('./sites/publication').ecrireEtat(db, { a_publier: true });
      await require('./jobs/boite').reveiller(db, 'livraison', 1).catch(function () { return null; });
      return { etat: 'revecu', url: n.url_apercu, message: 'son aperçu avait expiré : il revient au même lien d\'ici un quart d\'heure' };
    }
  }
  if (l.apercu_etat === 'demande' || l.apercu_etat === 'en_cours') return { etat: 'fabrication', message: 'déjà demandé : Noé le fabrique' };
  const d = Object.assign({}, l.data || {}, { apercu_promis: { le: iso(), par: par || 'sms' } });
  await db.update('hq_leads', { apercu_etat: 'demande', data: d, updated_at: iso() }, { eq: { id: l.id } });
  await require('./jobs/boite').reveiller(db, 'demo', 1).catch(function () { return null; });
  return { etat: 'demande', message: 'Noé le fabrique : quelques minutes' };
}

module.exports = { selection, demander, score, chaleur, raisonExclu, telE164, telLisible, portable, BESOINS, BESOINS_SMS, FINS, PAS_UNE_ENTREPRISE };
