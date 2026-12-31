// La cible de Novalemo (19 déc. 2026), sans réseau : qui peut recevoir un SMS (une entreprise sans site, avec un
// portable), dans quel ordre (ceux qui ont regardé leur aperçu, puis le besoin et la vie de l'entreprise), qui jamais
// (un fixe, un lieu qui n'est pas une entreprise, un STOP, un site qui date, un prospect déjà relancé par email),
// l'aperçu à la demande même fabrication coupée, la migration 22 et les rebonds « temporaires » qui reviennent.
// Rien ici ne demande Louis : aucun email ne lui part.
// Lance : node test/cible.js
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
const C = require('../lib/cible');
const R = require('../lib/sites/retours');
const mail = require('../lib/mail');

const partis = [];
mail.forcer({ mx: ['mx1.mail.ovh.net'], envoyer: async function (raw, o) { partis.push(o); } });
function base() { const db = DB.memory(); DB.forcer(db); garde.oublier(); return db; }
const JOUR = 86400000;
let n = 0;
async function lead(db, o) {
  n++;
  const l = Object.assign({ company_id: 'novalemo', dedupe: 'test:' + n, source: 'maps', name: 'Entreprise ' + n, sector: 'plombier', island: 'MQ', commune: 'Le Lamentin', phone: '0696 00 00 0' + (n % 10), site_state: 'aucun', status: 'a_appeler', score: 60, data: {} }, o);
  return (await db.insert('hq_leads', l))[0];
}
const l = function (db, id) { return db.tables.hq_leads.find(function (x) { return x.id === id; }); };

(async function () {
  const t0 = Date.now();

  // 1. le téléphone : format international, portable ou fixe, lisible
  assert.strictEqual(C.telE164('+596 596 42 96 13'), '+596596429613');
  assert.strictEqual(C.telE164('0696 27 44 46'), '+596696274446');
  assert.strictEqual(C.telE164('0690 12 34 56'), '+590690123456');
  assert.strictEqual(C.telE164('+33 6 12 34 56 78'), '+33612345678', 'un portable de métropole reste en +33');
  assert.strictEqual(C.telE164('+33 6 96 27 44 46'), '+596696274446', 'un portable de Martinique écrit en +33 (0696) retrouve son indicatif');
  assert.strictEqual(C.telE164('+33 596 42 96 13'), '+596596429613', 'un fixe de Martinique écrit en +33 retrouve son indicatif');
  assert.strictEqual(C.telE164('06 12 34 56 78'), '+33612345678');
  assert.strictEqual(C.telE164('pas de numéro'), null);
  assert.ok(C.portable('+596696274446') && !C.portable('+596596429613') && C.portable('+33612345678'), 'portable ou fixe');
  assert.strictEqual(C.telLisible('+596696274446'), '0696 27 44 46');
  assert.strictEqual(C.telLisible('+33612345678'), '06 12 34 56 78');
  console.log('Téléphone OK');

  // 2. la sélection : les entreprises sans site avec un portable ; ceux qui ont regardé leur aperçu en tête ; un fixe,
  // un point de vue, un site correct, un site qui date, un prospect déjà relancé, un STOP, un refus de SMS, un déjà
  // contacté par SMS, un hors zone n'y sont pas
  let db = base();
  await RT.semer(db);
  const lavage = await lead(db, { name: 'Lavage Éclat', sector: 'nettoyage professionnel', phone: '+596 696 39 59 09', data: { google: { avis: 168, note: 4.9, type: 'Services' } } });
  const facebook = await lead(db, { name: 'Que Facebook', site_state: 'reseau', phone: '0696 11 11 11', data: { google: { avis: 30, note: 4.6 } } });
  const petit = await lead(db, { name: 'Petit Portable', phone: '0697 22 33 44', data: { google: { avis: 0 } } });
  const fixe = await lead(db, { name: 'Que Un Fixe', phone: '+596 596 11 22 33', data: { google: { avis: 90, note: 4.8 } } });
  const vue = await lead(db, { name: 'Point de vue du Morne', sector: 'paysagiste', data: { google: { avis: 400, note: 4.2, type: 'Point de vue' } } });
  const correct = await lead(db, { name: 'Déjà Équipé', site_state: 'correct', data: { google: { avis: 50, note: 4.8 } } });
  const date = await lead(db, { name: 'Site Qui Date', site_state: 'douteux', data: { google: { avis: 50, note: 4.8 } } });
  const relance = await lead(db, { name: 'Relancé Trois Fois', site_state: 'vide', status: 'relance', email: 'r@relance.mq', data: { google: { avis: 40, note: 4.7 } } });
  const stop = await lead(db, { name: 'Stop', status: 'stop' });
  const refus = await lead(db, { name: 'Refus SMS', data: { sms: { stop: true, stop_le: new Date().toISOString() } } });
  const deja = await lead(db, { name: 'Déjà Texté', data: { sms: { envoye_le: new Date().toISOString() } } });
  const loin = await lead(db, { name: 'En Guadeloupe', island: 'GP', phone: '0690 12 34 56' });
  // il a ouvert son aperçu trois fois il y a un mois, son site date, et il avait reçu nos emails : il passe en tête
  const tiede = await lead(db, { name: 'Termites Test', sector: 'nettoyage professionnel', site_state: 'douteux', status: 'relance', email: 'termites@test.mq', phone: '0696 44 44 44', data: { google: { avis: 10, note: 4.6 }, vues: { n: 3, premier_le: new Date(Date.now() - 32 * JOUR).toISOString(), dernier_le: new Date(Date.now() - 30 * JOUR).toISOString() } } });
  const siteTiede = (await db.insert('hq_sites', { lead_id: tiede.id, slug: 'termites-test-1a2b', status: 'apercu', url_apercu: 'https://apercu.test/a/termites-test-1a2b/', version: 1, spec: { nom: 'Termites Test' }, data: {} }))[0];
  await db.update('hq_leads', { site_id: siteTiede.id, apercu_etat: 'publie' }, { eq: { id: tiede.id } });
  const s = await C.selection(db, {});
  const ids = s.rows.map(function (r) { return r.id; });
  assert.deepStrictEqual(ids, [tiede.id, lavage.id, facebook.id, petit.id], 'l\'ordre : le tiède, puis 168 avis, puis juste Facebook, puis le petit : ' + JSON.stringify(s.rows.map(function (r) { return r.nom + ' ' + r.score; })));
  [fixe, vue, correct, date, relance, stop, refus, deja, loin].forEach(function (x) { assert.ok(ids.indexOf(x.id) < 0, x.name + ' ne reçoit pas de SMS'); });
  assert.strictEqual(C.raisonExclu(l(db, fixe.id)), 'pas de portable');
  assert.strictEqual(C.raisonExclu(l(db, vue.id)), 'pas une entreprise (Point de vue)');
  assert.strictEqual(C.raisonExclu(l(db, date.id)), 'son site date seulement');
  assert.strictEqual(C.raisonExclu(l(db, correct.id)), 'a déjà un site');
  assert.strictEqual(C.raisonExclu(l(db, relance.id)), 'déjà relancé par email');
  assert.strictEqual(C.raisonExclu(l(db, refus.id)), 'a refusé les SMS');
  assert.strictEqual(C.raisonExclu(l(db, deja.id)), 'déjà contacté par SMS');
  assert.strictEqual(C.raisonExclu(l(db, loin.id)), 'hors zone');
  assert.ok(s.total === 4 && s.raisons['pas de portable'] === 1 && s.raisons['pas une entreprise'] === 1 && s.raisons.stop === 1, 'les raisons comptées : ' + JSON.stringify(s.raisons));
  const rl = s.rows[1];
  assert.ok(rl.tel === '+596696395909' && rl.tel_lisible === '0696 39 59 09' && rl.besoin === 'Pas de site' && rl.avis === 168 && rl.apercu === 'aucun' && !rl.chaud, 'la ligne : ' + JSON.stringify(rl));
  assert.ok(s.rows[0].chaud && s.rows[0].apercu === 'pret', 'le tiède : chaud, aperçu prêt');
  console.log('Sélection OK : ' + s.rows.map(function (r) { return r.nom + ' (' + r.score + ')'; }).join(', '));

  // 3. l'aperçu à la demande : déjà en ligne, expiré (revient au même lien), ou fabriqué par Noé même fabrication coupée
  const expire = await lead(db, { name: 'Aperçu Expiré' });
  const sx = (await db.insert('hq_sites', { lead_id: expire.id, slug: 'apercu-expire-9z9z', status: 'expire', url_apercu: 'https://apercu.test/a/apercu-expire-9z9z/', version: 1, spec: { nom: 'Aperçu Expiré' }, data: {} }))[0];
  let r = await C.demander(db, expire.id);
  assert.ok(r.etat === 'revecu' && r.url === 'https://apercu.test/a/apercu-expire-9z9z/' && db.tables.hq_sites.find(function (x) { return x.id === sx.id; }).status === 'apercu' && l(db, expire.id).apercu_etat === 'publie', 'expiré : il revient au même lien');
  assert.strictEqual((await C.demander(db, expire.id)).etat, 'pret', 'ensuite : prêt');
  assert.strictEqual((await C.demander(db, stop.id)).erreur, 'ce prospect ne veut plus être contacté');
  assert.strictEqual((await C.demander(db, loin.id)).erreur, 'hors zone');
  // Noé ne passe pas sans demande (fabrication coupée), et passe quand un aperçu est demandé, pour lui seul
  const budget = db.tables.hq_config.find(function (x) { return x.key === 'budget'; });
  assert.strictEqual(budget.value.fabrication, false, 'la fabrication est coupée');
  let c = await RT.cycle({ db: db, agentId: 'demo', secondes: 120 });
  assert.strictEqual(c.passages.length, 0, 'aucun aperçu demandé : Noé ne passe pas');
  r = await C.demander(db, lavage.id);
  assert.ok(r.etat === 'demande' && l(db, lavage.id).apercu_etat === 'demande' && l(db, lavage.id).data.apercu_promis.par === 'sms', 'demandé : ' + JSON.stringify(r));
  assert.strictEqual((await C.demander(db, lavage.id)).etat, 'fabrication', 'demandé deux fois : une seule fabrication');
  c = await RT.cycle({ db: db, agentId: 'demo', secondes: 120 });
  assert.ok(c.passages.length === 1 && c.passages[0].id === 'demo', 'un aperçu demandé : Noé passe, même fabrication coupée : ' + JSON.stringify(c.passages));
  console.log('Aperçu à la demande OK : en ligne, expiré remis au même lien, fabriqué par Noé même fabrication coupée');

  // 4. personne ne sollicite Louis : un prospect qui ouvre son aperçu ou regarde le paiement ne déclenche aucun email
  partis.length = 0;
  const sc = (await db.insert('hq_sites', { lead_id: facebook.id, slug: 'que-facebook-5c5c', status: 'apercu', url_apercu: 'https://apercu.test/a/que-facebook-5c5c/', version: 1, spec: { nom: 'Que Facebook' }, data: {} }))[0];
  await db.update('hq_leads', { site_id: sc.id, apercu_etat: 'publie' }, { eq: { id: facebook.id } });
  const cle = R.jeton(sc.slug);
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'page' });
  await R.traiter(db, { site: sc.slug, cle: cle, action: 'vu', quoi: 'commande' });
  assert.strictEqual(partis.length, 0, 'aucun email à Louis');
  assert.ok(C.chaleur(l(db, facebook.id)) > 0, 'mais il devient chaud : il passera en tête');
  console.log('Zéro sollicitation de Louis OK');

  // 5. la migration 22 sur une base comme celle de Louis : la prospection par email coupée, la file annulée avec sa
  // raison, une note (rien à faire) ; Chloé et Yanis n'écrivent plus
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
  assert.ok(ob.find(function (o) { return o.kind === 'relance'; }).status === 'annule' && /ne touchait que des entreprises qui ont déjà un site/.test(ob.find(function (o) { return o.kind === 'relance'; }).error), 'la relance qui attendait est annulée, avec sa raison');
  assert.ok(ob.find(function (o) { return o.kind === 'prospection'; }).status === 'envoye' && ob.find(function (o) { return o.kind === 'reponse'; }).status === 'a_valider', 'un email parti reste parti, une réponse à un prospect n\'est pas touchée');
  const notes = (db.tables.hq_messages || []).filter(function (x) { return x.to_id === 'louis' && x.subject === 'Prospection par email coupée'; });
  assert.ok(notes.length === 1 && /Rien à faire/.test(notes[0].body) && !/—|–/.test(notes[0].body), 'une note, rien à faire');
  assert.ok(!(await RT.semer(db)).seme, 'une seule fois');
  const ctx = { db: db, budget: b22, agent: { id: 'redacteur' }, compteurs: {} };
  const e1 = await require('../lib/jobs/ecrire').run(ctx), e2 = await require('../lib/jobs/relancer').run(Object.assign({}, ctx, { agent: { id: 'relanceur' } }));
  assert.ok(/Prospection par email coupée/.test(e1.resume) && /Prospection par email coupée/.test(e2.resume) && !e1.produit && !e2.produit, 'Chloé et Yanis n\'écrivent plus : ' + e1.resume + ' / ' + e2.resume);
  // rallumable depuis Coûts et budget
  await require('../lib/actions').agir('budget', { email_prospection: true });
  assert.strictEqual(db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value.email_prospection, true, 'rallumable');
  console.log('Migration 22 OK : emails de prospection coupés, la file annulée avec sa raison, une note sans rien à faire');

  // 6. les rebonds : « relay access denied » est définitif ; un rebond « temporaire » qui revient aussi
  const B = require('../lib/jobs/boite');
  const rb = B.trier({ from: 'mailer-daemon@mo584.mail-out.ovh.net', subject: 'Undelivered Mail Returned to Sender', headers: '' }, '', 'host mx.exemple.net said: 454 4.7.1 <contact@piscine-exemple.mq>: Relay access denied (in reply to RCPT TO command)');
  assert.ok(rb.kind === 'rebond' && rb.dur === true, 'relay access denied : définitif');
  const rt = B.trier({ from: 'mailer-daemon@x.net', subject: 'Undelivered Mail Returned to Sender', headers: '' }, '', '451 4.4.1 try again later');
  assert.ok(rt.kind === 'rebond' && rt.dur === false, 'un vrai rebond temporaire reste temporaire');
  console.log('Rebonds OK');

  console.log('Cible OK. Tout est vert en ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  process.exit(0);
})().catch(function (e) { console.error(e); process.exit(1); });
