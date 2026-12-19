// Les appels du 19 déc. 2026, sans réseau : la file classée (les entreprises sans site d'abord, ceux qui ont regardé
// leur aperçu en tête, les lieux qui ne sont pas des entreprises écartés), la fiche d'appel, le résultat de chaque appel
// (rappels aux bons moments, intéressé, opposition qui vaut partout), l'aperçu à la demande même fabrication coupée,
// l'email à Louis quand un prospect regarde son site (une fois par jour), le point du matin, la migration 22 et les
// rebonds « temporaires » qui reviennent.
// Lance : node test/appels.js
'use strict';
process.env.HQ_TOUR_PROJET = 'prj_tour'; process.env.HQ_TOUR_EQUIPE = 'team_test';
process.env.HQ_LOCAL = '1';
process.env.ANTHROPIC_API_KEY = 'test';
process.env.GOOGLE_MAPS_API_KEY = 'test';
process.env.HQ_MAIL_USER = 'contact@novalemo-test.fr'; process.env.HQ_MAIL_PASS = 'x';
delete process.env.HQ_AGENTS_ACTIFS; delete process.env.HQ_LOUIS_EMAIL;
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_VERCEL_TOKEN; delete process.env.VERCEL_TOKEN; delete process.env.HQ_STRIPE_KEY; delete process.env.STRIPE_SECRET_KEY;

const assert = require('assert');
require('./fakes');
const DB = require('../lib/db');
const garde = require('../lib/garde');
const RT = require('../lib/runtime');
const AP = require('../lib/appels');
const R = require('../lib/sites/retours');
const mail = require('../lib/mail');

const partis = [];
mail.forcer({ mx: ['mx1.mail.ovh.net'], envoyer: async function (raw, o) { partis.push(o); } });
function base() { const db = DB.memory(); DB.forcer(db); garde.oublier(); return db; }
const JOUR = 86400000;
const horaires = ['lundi: 07:30 – 12:00, 14:00 – 17:00', 'mardi: 07:30 – 17:00', 'mercredi: 07:30 – 17:00', 'jeudi: 07:30 – 17:00', 'vendredi: 07:30 – 17:00', 'samedi: 08:00 – 12:00', 'dimanche: Fermé'];
let n = 0;
async function lead(db, o) {
  n++;
  const l = Object.assign({ company_id: 'novalemo', dedupe: 'test:' + n, source: 'maps', name: 'Entreprise ' + n, sector: 'plombier', island: 'MQ', commune: 'Le Lamentin', phone: '+596 596 00 00 0' + (n % 10), site_state: 'aucun', status: 'a_appeler', score: 60, data: {} }, o);
  return (await db.insert('hq_leads', l))[0];
}
const l = function (db, id) { return db.tables.hq_leads.find(function (x) { return x.id === id; }); };

(async function () {
  const t0 = Date.now();

  // 1. le téléphone : format international, portable ou fixe, lisible, liens WhatsApp et SMS
  assert.strictEqual(AP.telE164('+596 596 42 96 13'), '+596596429613');
  assert.strictEqual(AP.telE164('0696 27 44 46'), '+596696274446');
  assert.strictEqual(AP.telE164('0690 12 34 56'), '+590690123456');
  assert.strictEqual(AP.telE164('+33 6 12 34 56 78'), '+33612345678', 'un portable de métropole reste en +33');
  assert.strictEqual(AP.telE164('+33 6 96 27 44 46'), '+596696274446', 'un portable de Martinique écrit en +33 (0696) retrouve son indicatif');
  assert.strictEqual(AP.telE164('+33 596 42 96 13'), '+596596429613', 'un fixe de Martinique écrit en +33 retrouve son indicatif');
  assert.strictEqual(AP.telE164('06 12 34 56 78'), '+33612345678');
  assert.strictEqual(AP.telE164('pas de numéro'), null);
  assert.ok(AP.portable('+596696274446') && !AP.portable('+596596429613') && AP.portable('+33612345678'), 'portable ou fixe');
  assert.strictEqual(AP.telLisible('+596696274446'), '0696 27 44 46');
  assert.strictEqual(AP.telLisible('+33612345678'), '06 12 34 56 78');
  const wa = AP.lienWhatsApp('+596696274446', 'Bonjour, voici : https://x.fr/a/b/');
  assert.ok(/^https:\/\/wa\.me\/596696274446\?text=Bonjour%2C%20voici/.test(wa), 'le lien WhatsApp : ' + wa);
  assert.ok(/^sms:\+596696274446\?&body=/.test(AP.lienSms('+596696274446', 'x')), 'le lien SMS');
  console.log('Téléphone OK');

  // 2. les horaires Google : ouvert maintenant, ou quand il ouvre (l'heure des Antilles, UTC-4)
  const lundi10 = new Date('2026-12-21T10:00:00-04:00'), lundi13 = new Date('2026-12-21T13:00:00-04:00'), vendredi19 = new Date('2026-12-18T19:30:00-04:00'), samedi13 = new Date('2026-12-19T13:00:00-04:00');
  assert.deepStrictEqual(AP.plages('lundi: 07:30 – 12:00, 14:00 – 17:00'), [[7.5, 12], [14, 17]]);
  assert.deepStrictEqual(AP.plages('dimanche: Fermé'), []);
  assert.deepStrictEqual(AP.plages('mardi: Ouvert 24h/24'), [[0, 24]]);
  assert.deepStrictEqual(AP.ouverture(horaires, lundi10), { ouvert: true, texte: 'Ouvert jusqu\'à 12 h' });
  assert.deepStrictEqual(AP.ouverture(horaires, lundi13), { ouvert: false, texte: 'Ouvre à 14 h' });
  assert.deepStrictEqual(AP.ouverture(horaires, vendredi19), { ouvert: false, texte: 'Fermé, ouvre demain à 8 h' });
  assert.deepStrictEqual(AP.ouverture(horaires, samedi13), { ouvert: false, texte: 'Fermé, ouvre lundi à 7 h 30' });
  assert.strictEqual(AP.ouverture([], lundi10), null);
  console.log('Horaires OK');

  // 3. la file : les entreprises sans site d'abord, ceux qui ont regardé leur aperçu en tête ; un point de vue, un site
  // correct, un prospect déjà relancé trois fois sans rien dire, un STOP, un sans téléphone n'y sont pas
  let db = base();
  await RT.semer(db);
  const lavage = await lead(db, { name: 'Lavage Éclat', sector: 'nettoyage professionnel', phone: '+596 696 39 59 09', data: { google: { avis: 168, note: 4.9, type: 'Services', horaires: horaires, maps: 'https://maps.google.com/?cid=1' } } });
  const petit = await lead(db, { name: 'Petit Fixe', phone: '+596 596 11 22 33', data: { google: { avis: 0 } } });
  const facebook = await lead(db, { name: 'Que Facebook', site_state: 'reseau', phone: '0696 11 11 11', data: { google: { avis: 30, note: 4.6 } } });
  const vue = await lead(db, { name: 'Point de vue du Morne', sector: 'paysagiste', data: { google: { avis: 400, note: 4.2, type: 'Point de vue' } } });
  const correct = await lead(db, { name: 'Déjà Équipé', site_state: 'correct', status: 'ecarte', data: { google: { avis: 50, note: 4.8 } } });
  const relance = await lead(db, { name: 'Relancé Trois Fois', site_state: 'douteux', status: 'relance', email: 'r@relance.mq', data: { google: { avis: 40, note: 4.7 } } });
  const stop = await lead(db, { name: 'Stop', status: 'stop' });
  const sansTel = await lead(db, { name: 'Sans Téléphone', phone: null, status: 'sans_contact' });
  // il a ouvert son aperçu trois fois il y a un mois, son site date, et il avait reçu nos emails : il passe en tête
  const tiede = await lead(db, { name: 'Termites Test', sector: 'nettoyage professionnel', site_state: 'douteux', status: 'relance', email: 'termites@test.mq', data: { google: { avis: 10, note: 4.6 }, vues: { n: 3, premier_le: new Date(Date.now() - 32 * JOUR).toISOString(), dernier_le: new Date(Date.now() - 30 * JOUR).toISOString() } } });
  const siteTiede = (await db.insert('hq_sites', { lead_id: tiede.id, slug: 'termites-test-1a2b', status: 'apercu', url_apercu: 'https://apercu.test/a/termites-test-1a2b/', version: 1, spec: { nom: 'Termites Test' }, data: {} }))[0];
  await db.update('hq_leads', { site_id: siteTiede.id, apercu_etat: 'publie' }, { eq: { id: tiede.id } });
  let f = await AP.file(db, {});
  const ids = f.rows.map(function (r) { return r.id; });
  assert.deepStrictEqual(ids, [tiede.id, lavage.id, facebook.id, petit.id], 'l\'ordre : le tiède, puis 168 avis et un portable, puis juste Facebook, puis le petit fixe : ' + JSON.stringify(f.rows.map(function (r) { return r.nom + ' ' + r.score; })));
  [vue, correct, relance, stop, sansTel].forEach(function (x) { assert.ok(ids.indexOf(x.id) < 0, x.name + ' n\'est pas dans la file'); });
  assert.strictEqual(AP.raisonExclu(l(db, vue.id)), 'pas une entreprise (Point de vue)');
  assert.strictEqual(AP.raisonExclu(l(db, relance.id)), 'déjà relancé par email');
  assert.strictEqual(f.compteurs.a_appeler, 4);
  // la fiche : pourquoi l'appeler, quoi dire, ses horaires, le lien WhatsApp seulement quand l'aperçu est prêt
  const fw = f.rows[1];
  assert.ok(/168 avis Google à 4,9 et pas de site/.test(fw.pourquoi), fw.pourquoi);
  assert.ok(/168 avis à 4,9, bravo/.test(fw.script.lignes[1]) && /« nettoyage professionnel Le Lamentin »/.test(fw.script.lignes[1]) && /Je peux vous préparer une page à votre nom, gratuitement/.test(fw.script.lignes[1]), 'l\'accroche dit vrai (pas d\'aperçu prêt : « je peux vous préparer ») : ' + fw.script.lignes[1]);
  assert.ok(/WhatsApp, à ce numéro/.test(fw.script.lignes[2]) && /99 € en une fois/.test(fw.script.lignes[3]) && /ne plus être appelé/.test(fw.script.lignes[4]), 'WhatsApp avec son accord, le prix, et son droit de s\'opposer');
  assert.ok(fw.portable && fw.tel === '+596696395909' && fw.tel_lisible === '0696 39 59 09' && !fw.whatsapp && fw.apercu.etat === 'aucun', 'pas d\'aperçu : pas de lien WhatsApp');
  assert.ok(fw.ouverture && typeof fw.ouverture.texte === 'string', 'ses horaires du jour');
  assert.ok(fw.script.objections.some(function (o) { return /Facebook/.test(o.q); }) && fw.script.objections.every(function (o) { return !/—|–/.test(o.r); }), 'les objections, sans tiret long');
  const ft = f.rows[0];
  assert.ok(/Il a ouvert son aperçu 3 fois/.test(ft.pourquoi) && /Je vous avais envoyé il y a quelques semaines une nouvelle version de votre site/.test(ft.script.lignes[1]), 'le tiède : on parle de ce qu\'on lui a envoyé, sans dire qu\'on l\'a vu ouvrir');
  assert.ok(!ft.portable && !ft.whatsapp && /Vous avez un portable/.test(ft.script.lignes[2]) && ft.apercu.url === 'https://apercu.test/a/termites-test-1a2b/', 'un fixe : pas de WhatsApp, on demande un portable ; son aperçu est prêt');
  const ff = f.rows.find(function (r) { return r.id === facebook.id; });
  assert.ok(/Juste une page sur les réseaux/.test(ff.pourquoi) && /Je vous ai trouvé sur les réseaux/.test(ff.script.lignes[1]), 'juste Facebook');
  console.log('File OK : ' + f.rows.map(function (r) { return r.nom + ' (' + r.score + ')'; }).join(', '));

  // 4. le résultat d'un appel
  // pas répondu le matin : on le remet au jour ouvré suivant l'après-midi ; trois fois : injoignable, hors de la file
  const vendrediMatin = new Date('2026-12-18T09:30:00-04:00').getTime();
  let r = await AP.noter(db, petit.id, 'pas_repondu', { maintenant: vendrediMatin });
  assert.ok(r.ok && l(db, petit.id).data.appel.rappel_le === '2026-12-21T18:30:00.000Z', 'vendredi matin sans réponse : lundi 14 h 30 (heure des Antilles) : ' + l(db, petit.id).data.appel.rappel_le);
  r = await AP.noter(db, petit.id, 'pas_repondu', { maintenant: new Date('2026-12-21T14:40:00-04:00').getTime() });
  assert.strictEqual(l(db, petit.id).data.appel.rappel_le, '2026-12-22T13:00:00.000Z', 'lundi après-midi sans réponse : mardi 9 h');
  f = await AP.file(db, {});
  assert.ok(f.rows.every(function (x) { return x.id !== petit.id; }) && (await AP.file(db, { vue: 'rappels' })).rows.some(function (x) { return x.id === petit.id; }), 'en attente de son rappel, il sort de « À appeler » et passe dans « Rappels »');
  r = await AP.noter(db, petit.id, 'pas_repondu');
  assert.ok(l(db, petit.id).data.appel.etat === 'injoignable' && AP.raisonExclu(l(db, petit.id)) === 'injoignable' && l(db, petit.id).status === 'a_appeler', 'trois fois sans réponse : injoignable, rien n\'est effacé');
  assert.strictEqual(l(db, petit.id).data.appels.length, 3, 'l\'historique de ses appels');
  assert.ok((await AP.file(db, { vue: 'faits' })).rows.some(function (x) { return x.id === petit.id && x.historique.length === 3; }), 'visible dans l\'historique');
  // un message laissé : deux jours ouvrés plus tard, 10 h
  await AP.noter(db, facebook.id, 'messagerie', { maintenant: vendrediMatin });
  assert.strictEqual(l(db, facebook.id).data.appel.rappel_le, '2026-12-22T14:00:00.000Z', 'message laissé vendredi : mardi 10 h');
  // rappeler à la demande (demain matin, dans un mois)
  assert.strictEqual(AP.quand('demain_matin', vendrediMatin), '2026-12-21T13:00:00.000Z', 'demain matin, un vendredi : lundi 9 h');
  assert.strictEqual(AP.quand('2h', vendrediMatin), new Date(vendrediMatin + 2 * 3600000).toISOString());
  assert.ok(Date.parse(AP.quand('mois', vendrediMatin)) > vendrediMatin + 28 * JOUR, 'dans un mois');
  // intéressé sans aperçu : statut intéressé, l'aperçu est demandé à Noé, il passe dans « En cours »
  r = await AP.noter(db, lavage.id, 'interesse');
  assert.ok(r.ok && r.apercu && r.apercu.etat === 'demande' && l(db, lavage.id).status === 'interesse' && l(db, lavage.id).apercu_etat === 'demande', 'intéressé : son aperçu est demandé : ' + JSON.stringify(r.apercu));
  assert.ok((await AP.file(db, { vue: 'en_cours' })).rows.some(function (x) { return x.id === lavage.id && x.apercu.etat === 'fabrication'; }), 'en cours, aperçu en fabrication');
  // l'aperçu envoyé sur WhatsApp : contacté, rappel deux jours ouvrés plus tard pour son avis
  await db.insert('hq_outbox', { lead_id: tiede.id, to_email: 'termites@test.mq', kind: 'relance', status: 'a_valider', subject: 'Re: x', body: 'x' });
  r = await AP.noter(db, tiede.id, 'envoye', { canal: 'whatsapp', maintenant: vendrediMatin });
  assert.ok(l(db, tiede.id).data.appel.etat === 'envoye' && l(db, tiede.id).data.appel.canal === 'whatsapp' && l(db, tiede.id).data.appel.rappel_le === '2026-12-22T14:00:00.000Z', 'aperçu envoyé : rappel mardi 10 h');
  assert.ok(db.tables.hq_outbox.filter(function (o) { return o.lead_id === tiede.id; }).every(function (o) { return o.status === 'annule'; }), 'la relance par email qui attendait est annulée');
  // il ne veut plus être appelé : STOP partout, son adresse ne reçoit plus rien
  const oppose = await lead(db, { name: 'Opposé', email: 'Patron@Oppose.MQ' });
  await db.insert('hq_outbox', { lead_id: oppose.id, to_email: 'patron@oppose.mq', kind: 'prospection', status: 'pret', subject: 'x', body: 'x' });
  r = await AP.noter(db, oppose.id, 'ne_plus_appeler');
  assert.ok(l(db, oppose.id).status === 'stop' && l(db, oppose.id).data.appel.etat === 'opposition', 'opposition : STOP');
  assert.ok(db.tables.hq_suppression.some(function (s) { return s.email === 'patron@oppose.mq'; }), 'son adresse ne reçoit plus rien');
  assert.ok(db.tables.hq_outbox.filter(function (o) { return o.lead_id === oppose.id; }).every(function (o) { return o.status === 'annule'; }), 'son email en attente est annulé');
  // pas intéressé (le motif sert à mieux viser), déjà un site, mauvais numéro
  const non = await lead(db, { name: 'Non Merci' });
  await AP.noter(db, non.id, 'pas_interesse', { motif: 'trop cher' });
  assert.ok(l(db, non.id).status === 'perdu' && /pas intéressé \(trop cher\)/.test(l(db, non.id).reason), 'pas intéressé, avec son motif');
  const equipe = await lead(db, { name: 'En Fait Équipé' });
  await AP.noter(db, equipe.id, 'deja_site');
  assert.ok(l(db, equipe.id).status === 'ecarte', 'il a déjà un site : écarté');
  const faux = await lead(db, { name: 'Faux Numéro' });
  await AP.noter(db, faux.id, 'mauvais_numero');
  assert.ok(AP.raisonExclu(l(db, faux.id)) === 'mauvais_numero', 'mauvais numéro : hors de la file');
  assert.ok((await AP.noter(db, faux.id, 'nimporte')).erreur, 'un résultat inconnu est refusé');
  console.log('Résultats OK : rappels aux bons moments, injoignable au troisième essai, intéressé, envoyé, opposition, motifs');

  // 5. l'aperçu à la demande : déjà en ligne, expiré (revient au même lien), ou fabriqué par Noé même fabrication coupée
  const expire = await lead(db, { name: 'Aperçu Expiré' });
  const sx = (await db.insert('hq_sites', { lead_id: expire.id, slug: 'apercu-expire-9z9z', status: 'expire', url_apercu: 'https://apercu.test/a/apercu-expire-9z9z/', version: 1, spec: { nom: 'Aperçu Expiré' }, data: {} }))[0];
  r = await AP.preparer(db, expire.id);
  assert.ok(r.etat === 'revecu' && r.url === 'https://apercu.test/a/apercu-expire-9z9z/' && db.tables.hq_sites.find(function (s) { return s.id === sx.id; }).status === 'apercu' && l(db, expire.id).apercu_etat === 'publie', 'expiré : il revient au même lien');
  assert.strictEqual((await AP.preparer(db, expire.id)).etat, 'pret', 'ensuite : prêt');
  assert.strictEqual((await AP.preparer(db, stop.id)).erreur, 'ce prospect ne veut plus être contacté');
  // Noé ne passe pas sans demande (fabrication coupée), et passe quand un aperçu est demandé, pour lui seul
  const RT2 = require('../lib/runtime');
  const budget = db.tables.hq_config.find(function (x) { return x.key === 'budget'; });
  assert.strictEqual(budget.value.fabrication, false, 'la fabrication est coupée');
  await db.update('hq_leads', { apercu_etat: null }, { eq: { id: lavage.id } });
  let c = await RT2.cycle({ db: db, agentId: 'demo', secondes: 120 });
  assert.strictEqual(c.passages.length, 0, 'aucun aperçu demandé : Noé ne passe pas');
  await AP.preparer(db, lavage.id);
  c = await RT2.cycle({ db: db, agentId: 'demo', secondes: 120 });
  assert.ok(c.passages.length === 1 && c.passages[0].id === 'demo', 'un aperçu demandé : Noé passe, même fabrication coupée : ' + JSON.stringify(c.passages));
  console.log('Aperçu à la demande OK : en ligne, expiré remis au même lien, fabriqué par Noé même fabrication coupée');

  // 6. l'alerte : un prospect regarde son site, un email part chez Louis (une fois par jour), sa fiche passe en tête
  partis.length = 0;
  const chaud = await lead(db, { name: 'Clim Chaude', sector: 'climatisation', phone: '0696 55 55 55', status: 'contacte', data: { google: { avis: 12, note: 4.8 } } });
  const sc = (await db.insert('hq_sites', { lead_id: chaud.id, slug: 'clim-chaude-5c5c', status: 'apercu', url_apercu: 'https://apercu.test/a/clim-chaude-5c5c/', version: 1, spec: { nom: 'Clim Chaude' }, data: {} }))[0];
  await db.update('hq_leads', { site_id: sc.id, apercu_etat: 'publie' }, { eq: { id: chaud.id } });
  const cle = R.jeton(sc.slug);
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'page' });
  assert.strictEqual(partis.length, 0, 'sans adresse pour les alertes, rien ne part');
  assert.ok(l(db, chaud.id).data.appel && l(db, chaud.id).data.appel.chaud_le, 'mais sa fiche est marquée chaude');
  await require('../lib/actions').agir('appel_alertes', { email: 'louis@exemple.fr' });
  assert.strictEqual(await AP.adresseLouis(db), 'louis@exemple.fr');
  assert.ok((await require('../lib/actions').agir('appel_alertes', { email: 'pas une adresse' })).erreur, 'une adresse invalide est refusée');
  // l'adresse posée : il revient sur son site, deux fois dans la journée
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'page' });
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'page' });
  assert.strictEqual(partis.length, 1, 'un seul email dans la journée : ' + partis.length);
  assert.ok(partis[0].to === 'louis@exemple.fr' && /Clim Chaude regarde son site en ce moment/.test(partis[0].subject) && /0696 55 55 55/.test(partis[0].text) && /\/#\/gestion\/appels/.test(partis[0].text) && partis[0].transactionnel, 'l\'email : qui, son numéro, le lien vers sa fiche : ' + JSON.stringify(partis[0]));
  assert.ok(!/—|–/.test(partis[0].text), 'pas de tiret long');
  f = await AP.file(db, {});
  assert.ok(f.rows[0].id === chaud.id && f.rows[0].chaud && f.compteurs.chauds === 1, 'il passe en tête de la file, marqué « regarde son site »');
  // il regarde le paiement : une autre alerte, la même journée
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'commande' });
  assert.ok(partis.length === 2 && /regarde le paiement de son site/.test(partis[1].subject), 'le paiement regardé : une autre alerte');
  // la pastille de la tour : ceux qui viennent de regarder et les rappels arrivés à l'heure
  const W = require('../lib/world');
  const m = await W.monde();
  assert.ok(m.compteurs.appels_maintenant >= 1, 'la pastille de la page Appels : ' + m.compteurs.appels_maintenant);
  console.log('Alertes OK : un email à Louis quand il regarde son site (une fois par jour), un autre pour le paiement, en tête de la file');

  // 7. le point du matin : les jours ouvrés à partir de 7 h 30, une fois
  partis.length = 0;
  const p1 = await AP.pointDuMatin(db, { maintenant: new Date('2026-12-21T07:00:00-04:00') });
  assert.ok(!p1.fait && partis.length === 0, 'trop tôt');
  const p2 = await AP.pointDuMatin(db, { maintenant: new Date('2026-12-21T07:45:00-04:00') });
  assert.ok(p2.fait && partis.length === 1 && /^Tes appels du jour : \d+ à passer/.test(partis[0].subject) && /- Clim Chaude \(climatisation, Le Lamentin\) : 0696 55 55 55/.test(partis[0].text), 'lundi 7 h 45 : le point part : ' + JSON.stringify(partis[0] && partis[0].text));
  const p3 = await AP.pointDuMatin(db, { maintenant: new Date('2026-12-21T09:00:00-04:00') });
  assert.ok(!p3.fait && partis.length === 1, 'une fois par jour');
  const p4 = await AP.pointDuMatin(db, { maintenant: new Date('2026-12-26T08:00:00-04:00') });
  assert.ok(!p4.fait, 'pas le samedi');
  console.log('Point du matin OK');

  // 8. la migration 22 sur une base comme celle de Louis : la prospection par email coupée, la file annulée avec sa
  // raison, Louis prévenu une fois ; Chloé et Yanis n'écrivent plus
  db = base();
  await RT.semer(db);
  db.tables.hq_config.find(function (x) { return x.key === 'seed'; }).value.version = 21;
  const lm = await lead(db, { name: 'Attend Sa Relance', status: 'relance', email: 'a@relance.mq', site_state: 'douteux' });
  await db.insert('hq_outbox', [{ lead_id: lm.id, to_email: 'a@relance.mq', kind: 'relance', status: 'a_valider', subject: 'Re: x', body: 'x' }, { lead_id: lm.id, to_email: 'a@relance.mq', kind: 'prospection', status: 'envoye', subject: 'x', body: 'x' }, { lead_id: lm.id, to_email: 'a@relance.mq', kind: 'reponse', status: 'a_valider', subject: 'Re: y', body: 'y' }]);
  const sm = await RT.semer(db);
  assert.ok(sm.seme, 'la migration passe');
  const b22 = db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value;
  assert.ok(b22.email_prospection === false && b22.fabrication === false, 'la prospection par email est coupée, le reste du budget ne bouge pas');
  const ob = db.tables.hq_outbox.filter(function (o) { return o.lead_id === lm.id; });
  assert.ok(ob.find(function (o) { return o.kind === 'relance'; }).status === 'annule' && /les appels remplacent/.test(ob.find(function (o) { return o.kind === 'relance'; }).error), 'la relance qui attendait est annulée, avec sa raison');
  assert.ok(ob.find(function (o) { return o.kind === 'prospection'; }).status === 'envoye' && ob.find(function (o) { return o.kind === 'reponse'; }).status === 'a_valider', 'un email parti reste parti, une réponse à un prospect n\'est pas touchée');
  assert.strictEqual((db.tables.hq_messages || []).filter(function (x) { return x.to_id === 'louis' && x.subject === 'Les appels remplacent les emails'; }).length, 1, 'Louis est prévenu');
  assert.ok(!(await RT.semer(db)).seme, 'une seule fois');
  const ctx = { db: db, budget: b22, agent: { id: 'redacteur' }, compteurs: {} };
  const e1 = await require('../lib/jobs/ecrire').run(ctx), e2 = await require('../lib/jobs/relancer').run(Object.assign({}, ctx, { agent: { id: 'relanceur' } }));
  assert.ok(/Prospection par email coupée/.test(e1.resume) && /Prospection par email coupée/.test(e2.resume) && !e1.produit && !e2.produit, 'Chloé et Yanis n\'écrivent plus : ' + e1.resume + ' / ' + e2.resume);
  // rallumable depuis Coûts et budget
  await require('../lib/actions').agir('budget', { email_prospection: true });
  assert.strictEqual(db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value.email_prospection, true, 'rallumable');
  console.log('Migration 22 OK : emails de prospection coupés, la file annulée avec sa raison, Louis prévenu une fois');

  // 9. les rebonds : « relay access denied » est définitif ; un rebond « temporaire » qui revient aussi
  const B = require('../lib/jobs/boite');
  const rb = B.trier({ from: 'mailer-daemon@mo584.mail-out.ovh.net', subject: 'Undelivered Mail Returned to Sender', headers: '' }, '', 'host mx.exemple.net said: 454 4.7.1 <contact@piscine-exemple.mq>: Relay access denied (in reply to RCPT TO command)');
  assert.ok(rb.kind === 'rebond' && rb.dur === true, 'relay access denied : définitif');
  const rt = B.trier({ from: 'mailer-daemon@x.net', subject: 'Undelivered Mail Returned to Sender', headers: '' }, '', '451 4.4.1 try again later');
  assert.ok(rt.kind === 'rebond' && rt.dur === false, 'un vrai rebond temporaire reste temporaire');
  console.log('Rebonds OK');

  console.log('Appels OK. Tout est vert en ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  process.exit(0);
})().catch(function (e) { console.error(e); process.exit(1); });
