// Simulation complète sans réseau : base en mémoire, Claude simulé, Google/GitHub/Afnic/annuaire/BODACC simulés,
// Vercel, Stripe et le registrar simulés. Novalemo en Martinique, pilote automatique de bout en bout.
// Lance : node test/sim.js
'use strict';
process.env.HQ_TOUR_PROJET = 'prj_tour'; process.env.HQ_TOUR_EQUIPE = 'team_test';
process.env.HQ_AGENTS_ACTIFS = 'tous'; // la simulation complète fait tourner tout le groupe (la liste réduite a son essai : test/garde.js)
process.env.HQ_LOCAL = '1';            // le cron sans secret ne passe qu'en local déclaré
process.env.ANTHROPIC_API_KEY = 'test';
process.env.GOOGLE_MAPS_API_KEY = 'test';
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_VERCEL_TOKEN; delete process.env.VERCEL_TOKEN; delete process.env.HQ_STRIPE_KEY; delete process.env.STRIPE_SECRET_KEY;
// La simulation complète rejoue la grille d'avant le 12 nov. 2026 (Essentiel 490 € ou 45 € par mois, Vitrine, Signature,
// Menu QR) : le code sait toujours vendre plusieurs formules et au mois si la grille les remet (anciennes commandes, essais).
// La grille du jour (99 € en une fois, une seule offre) et le message de Louis ont leur propre essai : test/offre.js.
require('../lib/config').NOVALEMO.grille = {
  essentiel: { nom: 'Essentiel', prix: 490, mois: 45, quoi: 'site d\'une page, complet, sur votre nom de domaine' },
  vitrine: { nom: 'Vitrine', prix: 990, mois: 89, quoi: 'site de plusieurs pages (accueil, services, à propos, contact), le plus choisi' },
  signature: { nom: 'Signature', prix: 1390, mois: 119, quoi: 'site complet avec une page par service, pensé pour Google' },
  menu: { nom: 'Menu QR', prix: 250, quoi: 'carte en ligne avec QR code pour la restauration' }
};

const assert = require('assert');
const fakes = require('./fakes');
const DB = require('../lib/db');
const db = DB.memory();
DB.forcer(db);

const runtime = require('../lib/runtime');
const world = require('../lib/world');
const { agir } = require('../lib/actions');
const tools = require('../lib/tools');
const C0 = function () { return { items: 0, leads: 0, emails: 0, messages: 0, places: 0 }; };
require('../lib/jobs/envoi').sansDelai(true);   // les réponses partent sans attendre ici ; le délai humain a son propre essai (bloc 31)
const dus = function (ids) { db.tables.hq_agents.forEach(function (a) { if (ids.indexOf(a.id) >= 0) { a.next_run_at = new Date(Date.now() - 60000).toISOString(); a.status = 'idle'; } }); };

(async function () {
  const t0 = Date.now();
  // 1. fondation
  const s = await runtime.semer(db);
  assert.ok(s.seme, 'la fondation doit se faire');
  // toute la simulation tient dans une seule journée, avec tout le groupe sur des appels factices : de la place dans ses
  // plafonds (les plafonds réels, 1 $ par jour et 25 $ par mois, ont leur essai : test/garde.js), et la fabrication
  // allumée (toute la chaîne, du prospect au site en ligne ; sa pause a son essai : test/relances.js)
  await db.update('hq_config', { value: Object.assign({}, db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value, { jour_usd: 20, mois_usd: 500, fabrication: true }) }, { eq: { key: 'budget' } });
  assert.strictEqual(db.tables.hq_agents.length, require('../lib/seed').AGENTS.length);
  assert.ok(db.tables.hq_agents.every(function (a) { return a.parent_id === null ? a.id === 'pdg' : true; }), 'tout le monde a un chef sauf le PDG');
  assert.ok(db.tables.hq_agents.some(function (a) { return a.id === 'livraison' && a.kind === 'job'; }) && db.tables.hq_agents.find(function (a) { return a.id === 'demo'; }).kind === 'job', 'Noé et Lucas travaillent');
  console.log('Fondation :', db.tables.hq_agents.length, 'agents,', db.tables.hq_companies.length, 'entreprises,', db.tables.hq_proposals.length, 'propositions');

  // 2. tout le monde dû maintenant (hébergement et paiement pas encore branchés)
  // le Studio 3D a son propre essai (test/studio.js) : ici ses travaux automatiques restent en pause, pour garder
  // l'ordre de passage des chasseurs de Novalemo (les numéros des prospects en dépendent)
  db.tables.hq_agents.forEach(function (a) { if (a.company_id === 'studio3d' && a.kind === 'job') a.status = 'paused'; });
  db.tables.hq_agents.forEach(function (a) { if (a.kind !== 'attente') a.next_run_at = new Date(Date.now() - 60000).toISOString(); });
  const c1 = await runtime.cycle({ db: db, secondes: 250 });
  assert.ok(c1.ok, 'cycle ok');
  console.log('Cycle 1 :', c1.passages.length, 'passages, dépense', c1.depense_jour, '$, appels Claude', fakes.appels());
  const leads = db.tables.hq_leads || [];
  console.log('Prospects :', leads.length, JSON.stringify(leads.reduce(function (o, l) { o[l.status] = (o[l.status] || 0) + 1; return o; }, {})));
  assert.ok(leads.some(function (l) { return l.source === 'maps'; }), 'des prospects Google Maps');
  assert.ok(!leads.some(function (l) { return /carrefour/i.test(l.name); }), 'les enseignes sont écartées');
  assert.ok(!leads.some(function (l) { return /gwada/i.test(l.name) || l.island === 'GP'; }), 'rien en Guadeloupe');
  assert.ok(leads.every(function (l) { return l.island === 'MQ'; }), 'tout est en Martinique');
  assert.ok(leads.some(function (l) { return l.source === 'domaines' && /climpro/i.test(l.dedupe); }), 'un nouveau domaine de Martinique');
  assert.ok(!leads.some(function (l) { return /gwada/.test(l.dedupe); }), 'le nouveau domaine de Guadeloupe est ignoré');
  assert.ok(leads.some(function (l) { return l.source === 'registre' && /MADININA/.test(l.name); }), 'une création BODACC en Martinique');
  assert.ok(!leads.some(function (l) { return /SCI DES PALMIERS|KARUKERA/.test(l.name); }), 'SCI et Guadeloupe écartées');
  const maps = require('../lib/jobs/maps');
  assert.ok(maps.lignes('climatisation | Guadeloupe\nMétiers : clim\nZones : Le Lamentin').every(function (x) { return x.zone !== 'Guadeloupe'; }), 'une rotation hors Martinique est ignorée');

  // 3. deuxième cycle : la rédactrice a des contacts, mais aucun aperçu publié (hébergement pas branché). Depuis le
  // 12 nov. 2026, Chloé écrit le message de Louis (lib/accroche.js) avec le lien de SON aperçu : sans aperçu, rien
  dus(['redacteur', 'contacts']);
  const appelsC2 = fakes.appels();
  const c2 = await runtime.cycle({ db: db, secondes: 250 });
  c2.passages.forEach(function (p) { if (/Chloé|Marcus/.test(p.nom)) console.log('  -', p.nom.padEnd(11), p.ok ? 'ok ' : 'ERR', p.saute ? '(sauté)' : '', '|', p.resume.slice(0, 140)); });
  let outbox = db.tables.hq_outbox || [];
  assert.ok(!outbox.some(function (o) { return o.kind === 'prospection'; }), 'pas d\'aperçu publié : aucun premier email');
  assert.ok(c2.passages.some(function (p) { return /Chloé/.test(p.nom) && /pas encore publiés/.test(p.resume); }), 'Chloé attend les aperçus');

  // le contrôle qualité remplace Louis
  let env = await runtime.charger(db);
  const chloe = env.agents.find(function (a) { return a.id === 'redacteur'; });
  const exC = tools.executeurs({ db: db, agent: chloe, agents: env.agents, budget: env.budget, compteurs: C0(), lirePage: async function () { return {}; } });
  const autre = db.tables.hq_leads.find(function (l) { return l.status === 'a_contacter' && l.email; }) || (await db.insert('hq_leads', { dedupe: 'test:ctrl', source: 'maps', name: 'Test Contrôle', island: 'MQ', email: 'test@controle-mq.fr', status: 'a_contacter', score: 60 }))[0];
  const refus = await exC.rediger_emails({ emails: [{ lead_id: autre.id, objet: 'Le site de Test', corps: 'Bonjour,\nOn vous fait votre site pour 450 €, une solution clé en main, je vous appelle demain ? Remise de 20 % cette semaine.\nLouis' }] });
  assert.ok(/REFUSÉ/.test(refus) && /450/.test(refus) && /appel/.test(refus) && /modifiable/.test(refus), 'prix hors grille, mot creux, remise, appel et site modifiable non dit : refusés : ' + refus);
  const gp = (await db.insert('hq_leads', { dedupe: 'test:gp', source: 'web', name: 'Garage Gwada', island: 'GP', email: 'a@gwada.fr', status: 'a_contacter', score: 70 }))[0];
  assert.ok(/hors zone/.test(await exC.rediger_emails({ emails: [{ lead_id: gp.id, objet: 'x', corps: 'y' }] })), 'Guadeloupe refusée à la rédaction');
  const okA = await exC.rediger_emails({ emails: [{ lead_id: autre.id, objet: 'Le site de ' + autre.name, corps: 'Bonjour,\n\nJe suis tombé sur ' + autre.name + ' en cherchant des entreprises en Martinique. Je peux vous préparer un aperçu de votre futur site, et le mettre en ligne sur votre nom de domaine avec l\'hébergement inclus la première année. Le site vous appartient, sans abonnement obligatoire, et tout reste modifiable.\n\nJe vous le prépare ?\n\nLouis\nNovalemo, sites internet en Martinique' }] });
  assert.ok(/ok/.test(okA), 'un email écrit à la main passe le contrôle : ' + okA);
  outbox = db.tables.hq_outbox || [];
  console.log('Emails :', outbox.length, outbox[0] ? '| ' + outbox[0].subject + ' -> ' + outbox[0].to_email : '');
  assert.ok(outbox.length >= 1 && outbox.every(function (o) { return /STOP/.test(o.body) && o.status === 'pret'; }), 'pilote automatique : STOP présent, email en file sans Louis');
  const ajout = await tools.executeurs({ db: db, agent: env.agents.find(function (a) { return a.id === 'partenaires'; }), agents: env.agents, budget: env.budget, compteurs: C0() }).ajouter_leads({ leads: [{ nom: 'Cabinet X', commune: 'Pointe-à-Pitre', source_url: 'https://x.fr' }, { nom: 'Cabinet Y', commune: 'Schœlcher', email: 'contact@cabinety.fr', source_url: 'https://y.fr' }] });
  assert.ok(/1 prospect\(s\) ajouté\(s\)/.test(ajout) && /hors Martinique/.test(ajout), 'les prescripteurs hors Martinique sont refusés : ' + ajout);
  // mode manuel : Louis coupe le pilote, les emails attendent sa validation
  await agir('budget', { envoi_auto: false });
  env = await runtime.charger(db);
  const exM = tools.executeurs({ db: db, agent: chloe, agents: env.agents, budget: env.budget, compteurs: C0(), lirePage: async function () { return {}; } });
  const lm = (await db.insert('hq_leads', { dedupe: 'test:manuel', source: 'maps', name: 'Manuel SARL', island: 'MQ', email: 'contact@manuel-mq.fr', status: 'a_contacter', score: 60 }))[0];
  const okM = await exM.rediger_emails({ emails: [{ lead_id: lm.id, objet: 'Le site de Manuel SARL', corps: 'Bonjour,\n\nEn cherchant les entreprises de nettoyage en Martinique, j\'ai vu que Manuel SARL n\'a pas encore de site qui la présente vraiment. Je peux vous préparer un aperçu de votre futur site, et le mettre en ligne sur votre nom de domaine avec l\'hébergement inclus la première année. Le site vous appartient, sans abonnement obligatoire, et tout reste modifiable.\n\nJe vous le prépare ?\n\nLouis\nNovalemo, sites internet en Martinique' }] });
  assert.ok(/ok/.test(okM) && db.tables.hq_outbox.find(function (o) { return o.lead_id === lm.id; }).status === 'a_valider', 'pilote coupé : validation de Louis');
  await agir('budget', { envoi_auto: true });

  const items = db.tables.hq_items || [];
  assert.ok(items.some(function (i) { return i.kind === 'reference' && i.status === 'valide'; }), 'références vérifiées');
  assert.ok(items.some(function (i) { return i.kind === 'repo'; }), 'fiche GitHub');

  // 4. Louis valide un projet d'entreprise, le PDG l'exécute
  const p = db.tables.hq_proposals.find(function (x) { return x.title === 'Créer Conformité Web'; });
  await agir('decider', { id: p.id, decision: 'valider', note: 'Go, prix OK.' });
  await runtime.cycle({ db: db, agentId: 'pdg', secondes: 200 });
  assert.strictEqual(db.tables.hq_companies.find(function (c) { return c.id === 'conformite'; }).status, 'active', 'Conformité Web devient active');

  // 5. garde-fous de hiérarchie, budget prioritaire pour Novalemo
  env = await runtime.charger(db);
  const dg = env.agents.find(function (a) { return a.id === 'dg_ecom'; });
  const pr = await db.insert('hq_proposals', { company_id: 'ecom', from_id: 'dircom_ecom', kind: 'depense', title: 'Test pub 200 €', justification: 'test', status: 'ouverte' });
  const ex = tools.executeurs({ db: db, agent: dg, agents: env.agents, budget: env.budget, compteurs: C0(), lirePage: async function () { return {}; } });
  assert.ok(/Louis/.test(await ex.decider({ proposition_id: pr[0].id, decision: 'valider', note: 'ok' })), 'une dépense part chez Louis');
  assert.ok((await ex.assigner({ a: 'dg_novalemo', titre: 'x', consigne: 'y' })).erreur, 'un DG ne commande pas un autre DG');
  // depuis le 9 nov. 2026, Novalemo a tout le budget du jour ; le Studio n'a plus de part, les autres presque rien
  const pl = env.budget.jour_usd;
  env.depense = 0.6 * pl; env.depenseSociete = { novalemo: 0.5 * pl, ecom: 0.1 * pl, studio3d: 0 };
  assert.ok(env.peutDepenser({ id: 'demo', company_id: 'novalemo' }) && !env.peutDepenser({ id: 'veille_ecom', company_id: 'ecom' }) && !env.peutDepenser({ id: 'scenariste', company_id: 'studio3d' }), 'budget : Novalemo a tout le budget, le Studio et les autres n\'en ont plus');

  // 6. la boîte d'envoi (pilote automatique)
  process.env.HQ_MAIL_USER = 'louis@novalemo-mq.fr'; process.env.HQ_MAIL_PASS = 'secret-de-test';
  const mail = require('../lib/mail'), ENVOI = require('../lib/jobs/envoi'), BOITE = require('../lib/jobs/boite');
  const partis = [], aRelever = [];
  let uid = 10;
  mail.forcer({
    mx: ['mx1.mail.ovh.net'],
    envoyer: async function (raw, o) { partis.push({ raw: raw.toString('utf8'), o: o }); },
    relever: async function (etat, garder) {
      const out = []; let dernier = (etat && etat.dernier) || 0;
      for (const m of aRelever.splice(0)) { dernier = Math.max(dernier, m.uid); if (await garder(m)) out.push(m); }
      return { etat: { uidValidity: '7', dernier: dernier }, messages: out, vus: out.length };
    },
    tester: async function () { return { smtp: { ok: true }, imap: { ok: true } }; },
    dns: async function (d) { return { domaine: d, fournisseur: 'OVH', mx: [], spf: { ok: true }, dkim: { ok: false, conseil: 'activer' }, dmarc: { ok: false, conseil: 'ajouter' }, verifie_le: new Date().toISOString() }; }
  });
  const reponse = function (o, de, texte, extra) {
    uid++;
    const mid = '<r' + uid + '@client.mq>';
    aRelever.push(Object.assign({ uid: uid, messageId: mid, inReplyTo: o.message_id, from: de, fromName: 'Jean Dupont', subject: 'Re: ' + o.subject, headers: 'In-Reply-To: ' + o.message_id + '\r\n', date: new Date(),
      source: Buffer.from('From: Jean Dupont <' + de + '>\r\nTo: louis@novalemo-mq.fr\r\nSubject: Re: ' + o.subject + '\r\nMessage-ID: ' + mid + '\r\nIn-Reply-To: ' + o.message_id + '\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n' + texte + '\r\n\r\nLe lun. 2 nov. 2026, Louis a écrit :\r\n> Répondez STOP pour ne plus recevoir de message.\r\n') }, extra || {}));
    return mid;
  };
  env = await runtime.charger(db);
  const prets = db.tables.hq_outbox.filter(function (o) { return o.status === 'pret'; });
  const e1 = await ENVOI.run({ db: db, budget: env.budget, limite: Date.now() + 120000, toujours: true, espacement: 0 });
  console.log('Envoi :', e1.resume, '|', partis.length, 'parti(s)');
  assert.strictEqual(partis.length, Math.min(2, prets.length), 'deux envois maximum par passage');
  const o1 = db.tables.hq_outbox.find(function (o) { return o.status === 'envoye'; });
  assert.ok(/^<hq\.\d+\.[a-f0-9]+@novalemo-mq\.fr>$/.test(o1.message_id), 'Message-ID reconnaissable');
  assert.ok(/List-Unsubscribe: <mailto:louis@novalemo-mq\.fr\?subject=STOP>/.test(partis[0].raw), 'désinscription en un clic');
  const l1 = db.tables.hq_leads.find(function (l) { return l.id === o1.lead_id; });
  assert.strictEqual(l1.status, 'contacte');
  // un email vers la Guadeloupe ne part jamais, même déjà en file
  const ogp = (await db.insert('hq_outbox', { lead_id: gp.id, to_email: gp.email, subject: 'x', body: 'y', status: 'pret', kind: 'prospection', step: 1 }))[0];
  assert.strictEqual((await ENVOI.envoyerUn(db, ogp)).raison, 'hors zone', 'garde-fou de zone à l\'envoi');

  // le prospect répond et demande un appel : Emma reste par email (le contrôle refuse l'appel, elle réécrit)
  reponse(o1, l1.email, 'Bonjour, oui ça m\'intéresse, vous pouvez m\'appeler demain ?');
  aRelever.push({ uid: 99, messageId: '<perso@ami.fr>', from: 'ami@exemple.fr', subject: 'Ce soir ?', headers: '', source: Buffer.from('Subject: Ce soir ?\r\n\r\nOn se voit ?') });
  const rv = await BOITE.releve({ db: db });
  console.log('Relève :', rv.resume);
  assert.ok(!(db.tables.hq_inbox || []).some(function (x) { return x.message_id === '<perso@ami.fr>'; }), 'le courrier personnel n\'est pas lu');
  assert.strictEqual(db.tables.hq_leads.find(function (l) { return l.id === l1.id; }).status, 'repondu');
  const cE = await runtime.cycle({ db: db, agentId: 'reponses', secondes: 200 });
  console.log('Emma :', cE.passages.map(function (x) { return x.resume; }).join(' | '));
  const rep = db.tables.hq_outbox.find(function (o) { return o.kind === 'reponse' && o.lead_id === l1.id; });
  assert.ok(rep && rep.status === 'pret' && !/appel|691/i.test(rep.body.replace(/par email/g, '')), 'réponse sans appel, partie en pilote automatique');
  assert.ok(rep.in_reply_to && /client\.mq/.test(rep.in_reply_to), 'dans le fil');
  assert.strictEqual(db.tables.hq_leads.find(function (l) { return l.id === l1.id; }).status, 'interesse');

  // STOP et rebond
  const o2 = db.tables.hq_outbox.find(function (o) { return o.status === 'envoye' && o.kind === 'prospection' && o.id !== o1.id; });
  if (o2) {
    const l2 = db.tables.hq_leads.find(function (l) { return l.id === o2.lead_id; });
    aRelever.push({ uid: 120, messageId: '<stop@x.fr>', inReplyTo: o2.message_id, from: l2.email, subject: 'Re: ' + o2.subject, headers: '', source: Buffer.from('Subject: Re\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nSTOP merci\r\n') });
    await BOITE.releve({ db: db });
    assert.strictEqual(db.tables.hq_leads.find(function (l) { return l.id === l2.id; }).status, 'stop', 'STOP appliqué');
  }
  assert.strictEqual(BOITE.trier({ subject: 'Réponse automatique : absent', headers: '' }, 'Je suis absent', '').kind, 'absence');

  // 7. LE PILOTE AUTOMATIQUE DE BOUT EN BOUT : aperçu, email, réponses, retouche, commande, paiement, domaine, mise en ligne
  process.env.HQ_VERCEL_TOKEN = 'test-vercel'; process.env.HQ_STRIPE_KEY = 'sk_live_simulation';
  const idv = await agir('identite', { entreprise: 'NOVALEM', forme: 'Entrepreneur individuel', siret: '103 405 247 00018', marque: 'Studio Novalem', prenom: 'Louis', nom: 'Renault', email: 'louis@novalemo-mq.fr', telephone: '0691 25 34 49', adresse: '11 rue de la Somme', cp: '49300', ville: 'Cholet', region: 'Maine-et-Loire', pays: 'FR' });
  assert.ok(idv.complete && idv.identite.telephone === '+590691253449', 'identité de vente complète');
  const lc = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:climeole', source: 'maps', name: 'Clim Éole', sector: 'climatisation', island: 'MQ', commune: 'Le Lamentin', website: 'https://climpro972.fr', site_state: 'douteux', email: 'jean@climeole.fr', email_source: 'site', phone: '+596 696 12 34 56', score: 92, status: 'a_contacter',
    data: { google: { place_id: 'px', note: 4.8, avis: 37, adresse: 'Zone de la Lézarde, 97232 Le Lamentin, Martinique', maps: 'https://maps.google.com/?cid=1', horaires: ['lundi: 07:30 – 17:00'] }, entreprise: { siren: '912345678', siret: '91234567800017', raison_sociale: 'CLIM EOLE', forme: 'SARL', adresse: 'ZONE DE LA LEZARDE 97232 LE LAMENTIN', dirigeant: 'Jean DUPONT', dirigeant_personne: true } } }))[0];
  // Noé fabrique et publie
  dus(['demo']);
  const cN = await runtime.cycle({ db: db, agentId: 'demo', secondes: 200 });
  console.log('Noé :', cN.passages.map(function (x) { return x.resume; }).join(' | '));
  let site = db.tables.hq_sites.find(function (x) { return x.lead_id === lc.id; });
  assert.ok(site, 'un site pour le prospect');
  assert.strictEqual(site.status, 'apercu', 'aperçu publié');
  assert.ok(site.spec.photos.length === 3 && site.spec.logo && site.spec.accent === '#e30613', 'photos, logo et couleur repris de son site');
  assert.ok(site.spec.da && site.spec.da.v === 3 && site.spec.da.modele === 'atelier' && site.spec.da.hero !== 'nu' && site.spec.photos.every(function (p) { return !p.credit; }), 'avec ses photos : le modèle Atelier, un haut de page qui les montre, aucune photo de banque : ' + JSON.stringify(site.spec.da));
  assert.ok(site.spec.metier === 'Climatisation' && site.spec.accroche === 'Pose, entretien et dépannage de climatiseurs pour les maisons et les commerces.', 'grand titre clair et phrase concrète, après le refus de la formule vide : ' + site.spec.metier + ' / ' + site.spec.accroche);
  assert.ok(!/\d/.test(site.spec.a_propos) && !/500 clients/.test(JSON.stringify(site.spec)), 'chiffres inventés refusés par le contrôle (deuxième essai de l\'atelier)');
  assert.ok(site.spec.legal && site.spec.legal.siren === '912345678' && site.spec.google.note === 4.8 && site.spec.contact.tel === '+596696123456', 'faits posés par le code');
  const l3 = db.tables.hq_leads.find(function (l) { return l.id === lc.id; });
  assert.ok(l3.apercu_etat === 'publie' && /^https:\/\/novalemo-martinique\.vercel\.app\/a\/clim-eole-[a-f0-9]{4}\/$/.test(l3.apercu_url), 'lien d\'aperçu prêt : ' + l3.apercu_url);
  const projet = fakes.VERCEL.projets.prj_sites;
  assert.ok(projet && projet.ssoProtection === null, 'projet public créé, protection coupée');
  let dep = fakes.VERCEL.deploiements[fakes.VERCEL.deploiements.length - 1];
  const chemins = dep.files.map(function (f) { return f.file; });
  assert.ok(chemins.indexOf('a/' + site.slug + '/index.html') >= 0 && chemins.indexOf('a/' + site.slug + '/mentions-legales/index.html') >= 0 && chemins.indexOf('_f/inter.woff2') >= 0 && chemins.indexOf('_n/cgv/index.html') >= 0 && chemins.indexOf('vercel.json') >= 0 && chemins.some(function (c) { return /\/img\/p1\.jpg$/.test(c); }), 'déploiement complet');
  // Chloé écrit le message de Louis avec le lien de l'aperçu, sans appeler Claude (12 nov. 2026)
  const appelsC7 = fakes.appels();
  dus(['redacteur']);
  await runtime.cycle({ db: db, agentId: 'redacteur', secondes: 200 });
  assert.strictEqual(fakes.appels(), appelsC7, 'Chloé écrit sans appel à Claude');
  let oc = db.tables.hq_outbox.find(function (o) { return o.lead_id === lc.id && o.kind === 'prospection'; });
  assert.ok(oc && oc.status === 'pret' && oc.body.indexOf(l3.apercu_url) >= 0 && /^v:L /.test(oc.angle) && /Voir votre site : https/.test(oc.body) && /modifiable/.test(oc.body), 'premier email (le message de Louis) avec le lien de l\'aperçu : ' + JSON.stringify({ oc: oc && { st: oc.status, lien: oc.body.indexOf(l3.apercu_url) }, lead: { id: lc.id, st: db.tables.hq_leads.find(function (l) { return l.id === lc.id; }).status, score: db.tables.hq_leads.find(function (l) { return l.id === lc.id; }).score }, prets: db.tables.hq_leads.filter(function (l) { return l.status === 'a_contacter' && ['publie', 'echec'].indexOf(l.apercu_etat) >= 0; }).map(function (l) { return l.id + ':' + l.score; }), boite: db.tables.hq_outbox.filter(function (o) { return o.kind === 'prospection'; }).map(function (o) { return o.lead_id + ':' + o.status; }) }));
  const sansLien = await exC.rediger_emails({ emails: [{ lead_id: lc.id, objet: 'x', corps: 'y' }] });
  assert.ok(/déjà un email/.test(sansLien), 'un seul premier email');
  env = await runtime.charger(db);
  partis.length = 0;
  db.tables.hq_outbox.filter(function (o) { return o.status === 'pret' && o.kind === 'prospection' && o.id !== oc.id; }).forEach(function (o) { o.status = 'annule'; });
  await ENVOI.run({ db: db, budget: env.budget, limite: Date.now() + 120000, toujours: true, espacement: 0 });
  oc = db.tables.hq_outbox.find(function (o) { return o.id === oc.id; });
  assert.strictEqual(oc.status, 'envoye', 'premier email parti');
  // il demande le prix
  reponse(oc, lc.email, 'Bonjour, c\'est joli ! Combien ça coûte ?');
  await BOITE.releve({ db: db });
  dus(['reponses']); fakes.EMMA.tentatives = 1;
  await runtime.cycle({ db: db, agentId: 'reponses', secondes: 200 });
  const rPrix = db.tables.hq_outbox.filter(function (o) { return o.lead_id === lc.id && o.kind === 'reponse'; }).pop();
  assert.ok(rPrix && /990 €/.test(rPrix.body) && rPrix.status === 'pret', 'prix de la grille, réponse partie seule');
  // il demande une retouche et envoie son logo
  const logo = (function () { const x = Buffer.alloc(5000, 9); x.writeUInt32BE(0x89504e47, 0); x.writeUInt32BE(400, 16); x.writeUInt32BE(380, 20); return x; })();
  const bnd = 'BOUNDARY42';
  uid++;
  aRelever.push({ uid: uid, messageId: '<r' + uid + '@client.mq>', inReplyTo: oc.message_id, from: lc.email, subject: 'Re: ' + oc.subject, headers: 'In-Reply-To: ' + oc.message_id + '\r\n', date: new Date(),
    source: Buffer.from('From: Jean <' + lc.email + '>\r\nSubject: Re: ' + oc.subject + '\r\nMessage-ID: <r' + uid + '@client.mq>\r\nIn-Reply-To: ' + oc.message_id + '\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="' + bnd + '"\r\n\r\n--' + bnd + '\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nPouvez-vous changer la couleur en turquoise et ajouter nos horaires ? Je vous joins notre logo.\r\n--' + bnd + '\r\nContent-Type: image/png; name="logo-climeole.png"\r\nContent-Disposition: attachment; filename="logo-climeole.png"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + logo.toString('base64') + '\r\n--' + bnd + '--\r\n') });
  await BOITE.releve({ db: db });
  assert.ok((db.tables.hq_fichiers || []).some(function (f) { return f.lead_id === lc.id && f.role === 'logo'; }), 'logo du client gardé');
  dus(['reponses']);
  await runtime.cycle({ db: db, agentId: 'reponses', secondes: 200 });
  site = db.tables.hq_sites.find(function (x) { return x.id === site.id; });
  assert.ok(site.revisions === 1 && site.version === 2 && site.spec.accent === '#0e9aa7' && /logo-/.test(site.spec.logo.fichier) && site.spec.contact.horaires[0] === 'Lundi au vendredi : 7 h 30 à 17 h', 'retouche faite : couleur, horaires, logo du client');
  assert.ok((await require('../lib/sites/publication').lireEtat(db)).a_publier, 'nouvelle version à publier');
  // Lucas publie la retouche
  dus(['livraison']);
  await runtime.cycle({ db: db, agentId: 'livraison', secondes: 200 });
  dep = fakes.VERCEL.deploiements[fakes.VERCEL.deploiements.length - 1];
  assert.ok(dep.files.some(function (f) { return /\/img\/logo-\d+\.png$/.test(f.file); }), 'le logo du client est en ligne');
  // il dit oui
  reponse(oc, lc.email, 'Parfait, ok pour la Vitrine, on y va !');
  await BOITE.releve({ db: db });
  dus(['reponses']);
  await runtime.cycle({ db: db, agentId: 'reponses', secondes: 200 });
  site = db.tables.hq_sites.find(function (x) { return x.id === site.id; });
  assert.ok(site.status === 'commande' && site.formule === 'vitrine' && Number(site.montant_eur) === 990 && site.domaine === 'clim-eole.com' && site.domaine_mode === 'achat', 'commande : Vitrine 990 €, domaine libre trouvé : ' + site.domaine);
  const lienStripe = fakes.STRIPE.liens.find(function (x) { return x.id === site.stripe.lien; });
  const lienMois = fakes.STRIPE.liens.find(function (x) { return x.id === site.stripe.lien_mois; });
  assert.ok(lienMois && lienMois.mensuel && lienMois.montant === 8900 && lienMois.params['subscription_data[metadata][site_id]'] === String(site.id) && !lienMois.params['invoice_creation[enabled]'], 'deux liens : en une fois et au mois (89 €, abonnement)');
  assert.ok(lienStripe.params['line_items[0][price]'] && lienStripe.params['metadata[site_id]'] === String(site.id) && lienStripe.params['restrictions[completed_sessions][limit]'] === '1' && /\/_n\/merci\/$/.test(lienStripe.params['after_completion[redirect][url]']), 'lien Stripe bien formé');
  const rCmd = db.tables.hq_outbox.filter(function (o) { return o.lead_id === lc.id && o.kind === 'reponse'; }).pop();
  assert.ok(rCmd.body.indexOf(lienStripe.url) >= 0 && rCmd.body.indexOf(lienMois.url) >= 0 && rCmd.status === 'pret', 'les deux liens de paiement partent dans la réponse');
  // il paie : Lucas encaisse, réserve le domaine, met en ligne, prévient
  fakes.payer(lienStripe.id);
  fakes.FAUX_EN_LIGNE.add('clim-eole.com');
  dus(['livraison']);
  await runtime.cycle({ db: db, agentId: 'livraison', secondes: 200 });
  site = db.tables.hq_sites.find(function (x) { return x.id === site.id; });
  console.log('Lucas (1) :', site.status, site.domaine, (site.data && site.data.commande && site.data.commande.id) || '');
  assert.ok(['livraison', 'en_ligne'].indexOf(site.status) >= 0 && site.paid_at, 'payé puis en livraison');
  assert.ok(fakes.VERCEL.achats.some(function (a) { return a.domaine === 'clim-eole.com' && a.corps.expectedPrice === 12.03 && a.corps.contactInformation.lastName === 'Renault' && a.corps.contactInformation.phone === '+590691253449'; }), 'domaine réservé au bon prix avec l\'identité de vente');
  assert.ok(fakes.STRIPE.desactives.indexOf(lienStripe.id) >= 0, 'lien de paiement désactivé');
  assert.strictEqual(db.tables.hq_leads.find(function (l) { return l.id === lc.id; }).status, 'client');
  dus(['livraison']);
  await runtime.cycle({ db: db, agentId: 'livraison', secondes: 200 });
  site = db.tables.hq_sites.find(function (x) { return x.id === site.id; });
  assert.strictEqual(site.status, 'en_ligne', 'site en ligne');
  assert.strictEqual(site.url_finale, 'https://clim-eole.com/');
  dep = fakes.VERCEL.deploiements[fakes.VERCEL.deploiements.length - 1];
  const fl = dep.files.map(function (f) { return f.file; });
  assert.ok(['index.html', 'services/index.html', 'a-propos/index.html', 'contact/index.html', 'mentions-legales/index.html', 'sitemap.xml'].every(function (f) { return fl.indexOf('s/' + site.slug + '/' + f) >= 0; }), 'les pages de la Vitrine sont servies');
  assert.ok(fakes.VERCEL.domaines['clim-eole.com'] && fakes.VERCEL.domaines['www.clim-eole.com'].redirect === 'clim-eole.com', 'domaine et www branchés');
  const services = db.tables.hq_outbox.filter(function (o) { return o.lead_id === lc.id && o.kind === 'service'; });
  assert.ok(services.some(function (o) { return /Paiement reçu/.test(o.subject); }) && services.some(function (o) { return /en ligne/.test(o.subject) && /https:\/\/clim-eole\.com/.test(o.body) && /invoice\.stripe\.com/.test(o.body); }), 'client prévenu : paiement, puis site en ligne avec facture');
  assert.ok(db.tables.hq_messages.some(function (m) { return m.to_id === 'louis' && /Vente : 990/.test(m.subject); }), 'Louis voit la vente passer (sans rien faire)');
  partis.length = 0;
  await ENVOI.run({ db: db, budget: env.budget, limite: Date.now() + 120000, toujours: true, espacement: 0 });
  assert.ok(partis.length >= 3, 'réponses et emails de service envoyés : ' + partis.length);
  // le rendu en ligne : rewrites par domaine, mentions légales du client, pas de bandeau d'aperçu
  const R = require('../lib/sites/rendu'), P = require('../lib/sites/publication');
  const vj = JSON.parse(P.vercelJson([{ slug: site.slug, domaine: 'clim-eole.com' }]).toString());
  assert.ok(vj.rewrites[0].has[0].value === 'clim-eole.com' && vj.rewrites[0].destination === '/s/' + site.slug + '/index.html' && vj.rewrites[2].destination === '/s/' + site.slug + '/:chemin/index.html' && !vj.trailingSlash, 'réécritures par domaine vers des fichiers (comportement vérifié sur Vercel)');
  const JU = require('../lib/sites/juridique');
  const live0 = R.rendre(site, { mode: 'live', url: 'https://clim-eole.com/', identite: idv.identite });
  const ml0 = live0.files.find(function (f) { return /mentions-legales/.test(f.file); }).data;
  assert.ok(!/RCS|SIREN|Directeur de la publication/.test(ml0) && /<strong>Clim Éole<\/strong>/.test(ml0) && /Téléphone : 0696 12 34 56/.test(ml0) && !JU.complet(site.spec), 'une piste de prospection n\'est jamais affichée comme identité légale tant que le client ne l\'a pas confirmée');
  // le client donne son SIRET : Margot retrouve l'entreprise et son siège dans le registre
  const conf = await JU.completer(JU.donneParClient(site.spec, { siret: '912 345 675 00017' }), lc);
  const siteConf = Object.assign({}, site, { spec: conf.spec });
  const live = R.rendre(siteConf, { mode: 'live', url: 'https://clim-eole.com/', identite: idv.identite });
  const ml = live.files.find(function (f) { return /mentions-legales/.test(f.file); }).data;
  assert.ok(conf.trouve && conf.spec.legal.confirme && /CLIM EOLE<\/strong>, SARL/.test(ml) && /RCS Fort-de-France 912 345 675/.test(ml) && /Siège social : Zone de la Lezarde, 97232 Le Lamentin/.test(ml) && /Directeur de la publication : Jean DUPONT \(gérant\)/.test(ml) && /Vercel Inc\.<br>440 N Barranca Avenue #4133, Covina, CA 91723/.test(ml) && /NOVALEM/.test(ml) && !/class="apercu"/.test(live.files[0].data) && !/noindex/.test(live.files[0].data), 'mentions légales du client, site public');
  const ap = R.rendre(site, { mode: 'apercu', contactNovalemo: 'louis@novalemo-mq.fr' }).files[0].data;
  assert.ok(/noindex/.test(ap) && /class="apercu"/.test(ap) && /Je veux ce site/.test(ap), 'aperçu privé avec bandeau');
  // « Je veux ce site » depuis une autre adresse : rattaché au bon prospect
  const autreSite = (await db.insert('hq_sites', { lead_id: autre.id, slug: 'test-autre-1234', status: 'apercu', spec: { nom: 'Test Contrôle', activite: 'nettoyage' }, published_at: new Date().toISOString() }))[0];
  aRelever.push({ uid: 300, messageId: '<veux@gmail.com>', from: 'patron.perso@gmail.com', subject: 'Je veux ce site : Test Contrôle', headers: '', source: Buffer.from('Subject: Je veux ce site : Test Contrôle\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nBonjour, comment on fait ?\r\n') });
  await BOITE.releve({ db: db });
  assert.ok(db.tables.hq_inbox.some(function (x) { return x.message_id === '<veux@gmail.com>' && x.lead_id === autre.id; }), 'bouton « Je veux ce site » rattaché au prospect');
  // un aperçu oublié expire au bout de 30 jours
  db.tables.hq_sites.filter(function (x) { return x.lead_id === autre.id; }).forEach(function (x) { x.published_at = new Date(Date.now() - 40 * 86400000).toISOString(); });
  Object.assign(db.tables.hq_leads.find(function (l) { return l.id === autre.id; }), { status: 'contacte', contacted_at: new Date(Date.now() - 40 * 86400000).toISOString() });   // contacté il y a plus de 30 jours
  db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'expiration'; });   // la passe d'expiration tourne toutes les 3 h
  dus(['livraison']);
  const cX = await runtime.cycle({ db: db, agentId: 'livraison', secondes: 200 });
  assert.strictEqual(db.tables.hq_sites.find(function (x) { return x.id === autreSite.id; }).status, 'expire', 'aperçu expiré');
  // ce que voit la tour
  const w = await world.monde(null);
  assert.ok(w.pilote.auto && w.pilote.vercel && w.pilote.stripe && w.pilote.identite && w.compteurs.en_ligne === 1 && w.compteurs.ca_eur === 990, 'la tour voit le pilote et la vente : ' + JSON.stringify(w.compteurs));
  const ls = await world.liste('sites', {});
  assert.ok(ls.rows.some(function (r) { return r.status === 'en_ligne' && r.lead && r.facture; }), 'liste des sites complète');
  // un an plus tard : l'hébergement de l'année suivante se facture seul (lien, rappel, paiement, ou pause)
  const LIV = require('../lib/jobs/livraison');
  const vivant = function () { return db.tables.hq_sites.find(function (x) { return x.id === site.id; }); };
  const ren = function () { return (vivant().data && vivant().data.renouvellement) || {}; };
  const recule = function (champ, jours) { const r = ren(); r[champ] = new Date(new Date(r[champ]).getTime() - jours * 86400000).toISOString(); };
  vivant().live_at = new Date(Date.now() - 340 * 86400000).toISOString();
  let rn = await LIV.renouvellements(db);
  const lienRen = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
  assert.ok(rn.liens === 1 && ren().lien === lienRen.id && !lienRen.params['custom_fields[0][key]'] && lienRen.params['after_completion[type]'] === 'hosted_confirmation', 'lien de renouvellement sans champ domaine');
  assert.strictEqual(fakes.STRIPE.prix[fakes.STRIPE.prix.length - 1].unit_amount, 2500, 'renouvellement à 25 €');
  assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === lc.id && o.kind === 'service' && /hébergement/.test(o.subject) && o.body.indexOf(lienRen.url) >= 0; }), 'le client reçoit le lien de l\'année');
  rn = await LIV.renouvellements(db);
  assert.strictEqual(rn.liens + rn.payes + rn.pauses, 0, 'rien de plus tant que l\'échéance est loin');
  const finAn1 = new Date(vivant().live_at).getTime() + 365 * 86400000;
  fakes.payer(lienRen.id, { amount_total: 2500, invoice: 'in_2' });
  rn = await LIV.renouvellements(db);
  assert.ok(rn.payes === 1 && ren().annees === 2 && !ren().lien && fakes.STRIPE.desactives.indexOf(lienRen.id) >= 0 && Math.abs(new Date(ren().jusqu_au).getTime() - (finAn1 + 365 * 86400000)) < 5000, 'renouvellement payé : un an de plus à partir de l\'échéance');
  assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === lc.id && /renouvelé/.test(o.subject) && /jusqu'au/.test(o.body); }), 'client remercié avec la nouvelle échéance');
  // l'année d'après, il ne paie pas : lien, rappel, avertissement, pause, chaque étape espacée (jamais tout d'un coup)
  ren().jusqu_au = new Date(Date.now() + 20 * 86400000).toISOString();
  rn = await LIV.renouvellements(db);
  assert.ok(rn.liens === 1 && ren().lien, 'lien de l\'année suivante');
  ren().jusqu_au = new Date(Date.now() - 10 * 86400000).toISOString();
  for (let k = 0; k < 4; k++) rn = await LIV.renouvellements(db);
  assert.ok(vivant().status === 'en_ligne' && !(ren().rappels), 'échéance déjà passée : pas de rappel moins de 5 jours après le lien, jamais de pause d\'un coup');
  recule('cree_le', 6); rn = await LIV.renouvellements(db);
  assert.strictEqual(ren().rappels, 1, 'rappel 5 jours après le lien');
  rn = await LIV.renouvellements(db);
  assert.strictEqual(ren().rappels, 1, 'avertissement pas avant 7 jours après le rappel');
  recule('rappel1_le', 8); rn = await LIV.renouvellements(db);
  assert.ok(ren().rappels === 2 && new Date(ren().pause_prevue).getTime() > Date.now() + 13 * 86400000, 'avertissement : pause annoncée au moins 14 jours plus tard');
  rn = await LIV.renouvellements(db);
  assert.strictEqual(vivant().status, 'en_ligne', 'pas de pause avant la date annoncée');
  ren().pause_prevue = new Date(Date.now() - 60000).toISOString();
  fakes.VERCEL.autoRenewEchecs = 1;
  rn = await LIV.renouvellements(db);
  assert.ok(vivant().status === 'pause' && ren().auto_a_couper && fakes.VERCEL.autoRenew['clim-eole.com'] !== false, 'pause ; Vercel a refusé de couper le renouvellement du domaine, à refaire');
  rn = await LIV.renouvellements(db);
  assert.ok(fakes.VERCEL.autoRenew['clim-eole.com'] === false && ren().auto_coupe && !ren().auto_a_couper, 'renouvellement du domaine coupé au passage suivant');
  assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === lc.id && /en pause/.test(o.subject); }), 'client prévenu de la pause');
  const svP = await P.suivre(db, {});
  if (!(svP.suite && svP.suite.publie)) { const pubP = await P.publier(db, { raison: 'test pause' }); assert.ok(pubP.publie, 'publication de la pause : ' + pubP.resume); }
  const depP = fakes.VERCEL.deploiements[fakes.VERCEL.deploiements.length - 1].files.map(function (f) { return f.file; });
  const vjp = JSON.parse(P.vercelJson([], [{ domaine: 'clim-eole.com' }]).toString());
  assert.ok(depP.indexOf('_n/pause/index.html') >= 0 && depP.indexOf('s/' + site.slug + '/index.html') < 0 && vjp.rewrites.every(function (x) { return x.destination === '/_n/pause/index.html'; }) && vjp.rewrites.length === 2, 'site en pause : page neutre sur son domaine');
  const emmaA = db.tables.hq_agents.find(function (a) { return a.id === 'reponses'; });
  const cmdPause = await tools.executeurs({ db: db, agent: emmaA, agents: db.tables.hq_agents, budget: env.budget, compteurs: C0() }).commande({ reponse_id: db.tables.hq_inbox.filter(function (x) { return x.lead_id === lc.id && x.kind === 'reponse'; }).pop().id, formule: 'vitrine' });
  assert.ok(/en pause/.test(JSON.stringify(cmdPause)), 'Emma ne revend pas un site en pause : ' + JSON.stringify(cmdPause).slice(0, 120));
  const lienPause = ren().lien;
  fakes.payer(lienPause, { amount_total: 2500, invoice: 'in_3' });
  fakes.VERCEL.autoRenewEchecs = 1;
  rn = await LIV.renouvellements(db);
  assert.ok(vivant().status === 'en_ligne' && ren().annees === 3 && ren().auto_coupe && new Date(ren().jusqu_au).getTime() > Date.now() + 364 * 86400000, 'payé en retard : remis en ligne, un an à partir du paiement');
  rn = await LIV.renouvellements(db);
  assert.ok(fakes.VERCEL.autoRenew['clim-eole.com'] === true && !ren().auto_coupe, 'renouvellement du domaine remis au passage suivant (Vercel avait refusé une fois)');
  console.log('Renouvellements OK : lien, paiement, rappels, pause, reprise');

  // les garde-fous de la revue : argent, STOP, usurpation, envois ratés, aperçus expirés, zone, liens nus
  {
  const exE = function () { return tools.executeurs({ db: db, agent: emmaA, agents: db.tables.hq_agents, budget: env.budget, compteurs: C0() }); };
  const nouveauClient = async function (cle, nom, email) {
    const l = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:' + cle, source: 'maps', name: nom, sector: 'garage', island: 'MQ', commune: 'Le Robert', email: email, email_source: 'site', score: 80, status: 'repondu' }))[0];
    const st = (await db.insert('hq_sites', { lead_id: l.id, slug: cle + '-1a2b', status: 'apercu', spec: { nom: nom, activite: 'garage' }, url_apercu: 'https://novalemo-martinique.vercel.app/a/' + cle + '-1a2b/', published_at: new Date().toISOString() }))[0];
    await db.update('hq_leads', { site_id: st.id, apercu_etat: 'publie', apercu_url: st.url_apercu }, { eq: { id: l.id } });
    const ib = (await db.insert('hq_inbox', { message_id: '<' + cle + '@client.mq>', lead_id: l.id, from_email: email, subject: 'Re: votre site', body: 'Ok', kind: 'reponse', status: 'nouveau', data: { confiance: 'adresse' } }))[0];
    return { l: l, s: st, ib: ib };
  };
  const leSite = function (id) { return db.tables.hq_sites.find(function (x) { return x.id === id; }); };
  const lucas = async function () { dus(['livraison']); await runtime.cycle({ db: db, agentId: 'livraison', secondes: 200 }); };
  // 1. il paie l'ancien lien (Essentiel) juste après qu'Emma a créé celui de la Vitrine : vu, au bon prix ; puis un second paiement est remboursé
  const ga = await nouveauClient('garage-test', 'Garage Test', 'garage@test-mq.fr');
  const gc1 = await exE().commande({ reponse_id: ga.ib.id, formule: 'essentiel', paiement: 'une_fois' });
  const L1 = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
  const gc2 = await exE().commande({ reponse_id: ga.ib.id, formule: 'vitrine', paiement: 'une_fois' });
  const L2 = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
  assert.ok(gc1.lien_paiement && gc2.lien_paiement && L1.id !== L2.id && leSite(ga.s.id).stripe.liens.length === 2 && fakes.STRIPE.desactives.indexOf(L1.id) >= 0, 'changement de formule : nouveau lien, l\'ancien reste suivi');
  fakes.payer(L1.id, { amount_total: 49000, invoice: 'in_g1', customer_details: { email: 'garage@test-mq.fr', name: 'G' } });
  const gc3 = await exE().commande({ reponse_id: ga.ib.id, formule: 'signature', paiement: 'une_fois' });
  assert.ok(/déjà payé/.test(gc3.erreur || ''), 'pas de troisième lien quand un paiement existe');
  await lucas();
  assert.ok(['paye', 'livraison', 'en_ligne'].indexOf(leSite(ga.s.id).status) >= 0 && leSite(ga.s.id).formule === 'essentiel' && Number(leSite(ga.s.id).montant_eur) === 490, 'paiement de l\'ancien lien vu, formule réellement payée : ' + leSite(ga.s.id).status + ' ' + leSite(ga.s.id).formule);
  fakes.payer(L2.id, { amount_total: 99000, invoice: 'in_g2', customer_details: { email: 'garage@test-mq.fr', name: 'G' } });
  await lucas();
  assert.ok(fakes.STRIPE.rembourses.indexOf('pi_' + L2.id) >= 0 && db.tables.hq_outbox.some(function (o) { return o.lead_id === ga.l.id && /double remboursé/.test(o.subject); }), 'second paiement remboursé tout seul, client prévenu');
  // 2. paiement de test (clé ou carte de test) : rien n'est acheté, le site redevient un aperçu
  const tt = await nouveauClient('test-carte', 'Test Carte', 'carte@test-mq.fr');
  await exE().commande({ reponse_id: tt.ib.id, formule: 'essentiel', paiement: 'une_fois' });
  const LT = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
  const achatsAvant = fakes.VERCEL.achats.length;
  fakes.payer(LT.id, { livemode: false, amount_total: 49000 });
  await lucas();
  assert.ok(leSite(tt.s.id).status === 'apercu' && fakes.VERCEL.achats.length === achatsAvant && db.tables.hq_messages.some(function (m) { return /Paiement de test/.test(m.subject || ''); }), 'paiement de test : aucun achat, retour à l\'aperçu');
  process.env.HQ_STRIPE_KEY = 'sk_test_essai';
  const cT = await exE().commande({ reponse_id: tt.ib.id, formule: 'vitrine', paiement: 'une_fois' });
  assert.ok(/mode test/.test(cT.erreur || '') && db.tables.hq_config.some(function (c) { return c.key === 'alerte:stripe_test'; }), 'clé de test : pas de lien inutilisable envoyé à un vrai client');
  process.env.HQ_STRIPE_KEY = 'sk_live_simulation';
  // 3. commande de domaine ratée : ce nom est écarté, Louis prévenu une fois, un autre nom est réservé
  const gfl = await nouveauClient('fleurs-test', 'Fleurs Test', 'fleurs@test-mq.fr');
  await exE().commande({ reponse_id: gfl.ib.id, formule: 'essentiel', paiement: 'une_fois' });
  const LF = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
  fakes.VERCEL.echecs.add('fleurs-test.com');
  fakes.payer(LF.id, { amount_total: 49000, customer_details: { email: 'fleurs@test-mq.fr', name: 'F' } });
  await lucas(); await lucas(); await lucas();
  const sf = leSite(gfl.s.id);
  assert.ok(sf.domaine && sf.domaine !== 'fleurs-test.com' && (sf.data.commande_ratee || []).indexOf('fleurs-test.com') >= 0 && fakes.VERCEL.achats.filter(function (a) { return a.domaine === 'fleurs-test.com'; }).length === 1 && db.tables.hq_messages.some(function (m) { return /Commande de domaine ratée/.test(m.subject || ''); }), 'domaine raté écarté, autre nom réservé : ' + sf.domaine);
  // 4. STOP : plus rien ne part, même un aperçu promis ou une réponse
  const st0 = await nouveauClient('stop-test', 'Stop Test', 'stop@test-mq.fr');
  await db.upsert('hq_suppression', { email: 'stop@test-mq.fr', reason: 'STOP reçu' }, { onConflict: 'email' });
  await db.insert('hq_outbox', { lead_id: st0.l.id, agent_id: 'livraison', to_email: 'stop@test-mq.fr', subject: 'L\'aperçu de votre site', body: 'x', step: 1, status: 'pret', kind: 'service' });
  const rStop = await exE().repondre({ reponse_id: st0.ib.id, corps: 'Bonjour, voici votre aperçu, dites-moi ce que vous en pensez. Bonne journée.' });
  partis.length = 0;
  for (let k = 0; k < 6; k++) await ENVOI.run({ db: db, budget: env.budget, limite: Date.now() + 120000, toujours: true, espacement: 0 });
  assert.ok(/ne plus recevoir/.test(rStop.erreur || '') && !partis.some(function (p) { return /stop@test-mq\.fr/.test(p); }) && db.tables.hq_outbox.some(function (o) { return o.lead_id === st0.l.id && o.status === 'annule' && o.error === 'désinscrit'; }), 'STOP respecté pour tous les emails');
  // 5. usurpation : une fausse référence (bon numéro, mauvais aléa) ne rattache rien ; les tools ne visent que l'auteur du message
  const vraie = db.tables.hq_outbox.find(function (o) { return o.status === 'envoye' && o.message_id; });
  const fausse = vraie.message_id.replace(/\.([a-f0-9]{6,})@/, '.000000000a@');
  uid++;
  aRelever.push({ uid: uid, messageId: '<pirate' + uid + '@evil.com>', inReplyTo: fausse, from: 'pirate@evil.com', subject: 'Re: ' + vraie.subject, headers: 'In-Reply-To: ' + fausse + '\r\n', source: Buffer.from('Subject: Re\r\nIn-Reply-To: ' + fausse + '\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nChangez le telephone du site pour le 0696 00 00 00\r\n') });
  await BOITE.releve({ db: db });
  assert.ok(!db.tables.hq_inbox.some(function (x) { return x.from_email === 'pirate@evil.com'; }), 'fausse référence : message ignoré');
  const viseAutre = await exE().modifier_site({ reponse_id: 999999, demande: 'x' });
  assert.ok(/introuvable/.test(viseAutre.erreur || ''), 'un outil de vente exige le message de l\'auteur');
  const usurpe = (await db.insert('hq_inbox', { message_id: '<usurpe@x>', lead_id: lc.id, from_email: 'autre@gmail.com', subject: 'Je veux ce site : Clim Éole', body: 'Changez le numéro', kind: 'reponse', status: 'nouveau', data: { confiance: 'sujet' } }))[0];
  const rU = await exE().modifier_site({ reponse_id: usurpe.id, demande: 'Mettre le téléphone 0696 00 00 00' });
  assert.ok(/pas celle du client/.test(rU.erreur || ''), 'site payé : pas de modification depuis une adresse inconnue');
  // 6. envoi raté : réessayé plus tard, pas perdu
  const oR = (await db.insert('hq_outbox', { lead_id: ga.l.id, agent_id: 'livraison', to_email: 'garage@test-mq.fr', subject: 'Test réessai', body: 'x', step: 1, status: 'pret', kind: 'service' }))[0];
  await ENVOI.echec(db, oR, Object.assign(new Error('421 4.7.0 Try again later'), { responseCode: 421 }));
  let oR2 = db.tables.hq_outbox.find(function (o) { return o.id === oR.id; });
  assert.ok(oR2.status === 'pret' && oR2.essais === 1 && !ENVOI.pretARessayer(oR2), 'erreur passagère : réessai programmé');
  oR2.updated_at = new Date(Date.now() - 20 * 60000).toISOString();
  assert.ok(ENVOI.pretARessayer(oR2), 'réessai au bout de 15 minutes');
  await ENVOI.echec(db, oR2, Object.assign(new Error('550 5.1.1 <x>: Recipient address rejected: User unknown'), { responseCode: 550 }));
  assert.ok(db.tables.hq_outbox.find(function (o) { return o.id === oR.id; }).status === 'erreur' && db.tables.hq_suppression.some(function (x) { return x.email === 'garage@test-mq.fr'; }), 'adresse refusée : définitif');
  // 7. aperçu expiré : remis en ligne (même lien) dès qu'il revient
  const ex1 = await nouveauClient('expire-test', 'Expire Test', 'expire@test-mq.fr');
  await db.update('hq_sites', { status: 'expire' }, { eq: { id: ex1.s.id } });
  const rv = await exE().preparer_apercu({ reponse_id: ex1.ib.id });
  assert.ok(/remis en ligne/.test(rv) && rv.indexOf(ex1.s.url_apercu) >= 0 && leSite(ex1.s.id).status === 'apercu', 'aperçu expiré remis en ligne : ' + rv);
  // 8. zone : un numéro de Guadeloupe sans commune ne passe pas ; un lien nu est vu par le contrôle
  const zz = await tools.executeurs({ db: db, agent: db.tables.hq_agents.find(function (a) { return a.id === 'partenaires'; }), agents: db.tables.hq_agents, budget: env.budget, compteurs: C0() }).ajouter_leads({ leads: [{ nom: 'Cabinet Gwada', telephone: '0590 12 34 56', source_url: 'https://z.fr' }, { nom: 'Cabinet Madinina', telephone: '0596 12 34 56', source_url: 'https://m.fr' }] });
  assert.ok(/1 prospect\(s\) ajouté/.test(zz) && /1 refusé/.test(zz), 'preuve de Martinique exigée : ' + zz);
  assert.ok(!require('../lib/qualite').verifier('reponse', '', 'Bonjour, merci pour votre message. Vous pouvez régler ici : www.payer-vite.com/carte et je lance tout de suite. Bonne journée.', { hotes: ['buy.stripe.com'] }).ok, 'lien sans https détecté');
  // 9. plus de 1 000 lignes : la base pagine (Supabase plafonne chaque requête)
  const gros = []; for (let k = 0; k < 1300; k++) gros.push({ email: 'x' + k + '@vide.fr', reason: 'test' });
  await db.insert('hq_suppression', gros);
  assert.ok((await db.select('hq_suppression', { limit: 5000 })).length >= 1300, 'pagination au-delà de 1 000 lignes');
  db.tables.hq_suppression = db.tables.hq_suppression.filter(function (x) { return x.reason !== 'test'; });
  // 10. relevé des paiements : plus de 60 commandes ouvertes, le paiement d'une nouvelle est vu, en une requête Stripe
  {
    const ouverts = [];
    for (let k = 0; k < 70; k++) ouverts.push({ slug: 'cmd-' + k + '-aaaa', status: 'commande', spec: { nom: 'Cmd ' + k }, stripe: { lien: 'plink_vieux_' + k, liens: [{ id: 'plink_vieux_' + k }], cree_le: new Date(Date.now() - 10 * 86400000).toISOString() } });
    await db.insert('hq_sites', ouverts);
    const gc = await nouveauClient('apres-soixante', 'Apres Soixante', 'apres@test-mq.fr');
    await exE().commande({ reponse_id: gc.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const L70 = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    fakes.payer(L70.id, { amount_total: 49000, customer_details: { email: 'apres@test-mq.fr', name: 'A' } });
    const parLien0 = fakes.STRIPE.parLien;
    await lucas();
    assert.ok(['paye', 'livraison', 'en_ligne'].indexOf(leSite(gc.s.id).status) >= 0, 'au-delà de 60 commandes ouvertes, le paiement est vu');
    assert.ok(fakes.STRIPE.parLien - parLien0 < 5 && fakes.STRIPE.globales > 0, 'un relevé global, pas une requête par lien : ' + (fakes.STRIPE.parLien - parLien0));
    // une commande jamais payée expire 45 jours après son lien, même si un déploiement vient de dater le site
    db.tables.hq_sites.filter(function (x) { return /^cmd-/.test(x.slug); }).forEach(function (x) { x.stripe.cree_le = new Date(Date.now() - 50 * 86400000).toISOString(); x.updated_at = new Date().toISOString(); });
    await LIV.expirer(db, { force: true });
    assert.ok(db.tables.hq_sites.filter(function (x) { return /^cmd-/.test(x.slug); }).every(function (x) { return x.status === 'expire'; }), 'commandes de plus de 45 jours expirées, sans plafond');
  }
  // 11. 35 clients qui ne font jamais leur réglage DNS ne bloquent pas un nouveau site payé
  {
    const bloques = [];
    for (let k = 0; k < 35; k++) bloques.push({ slug: 'dns-' + k + '-bbbb', status: 'livraison', domaine: 'client' + k + '.fr', domaine_mode: 'client', spec: { nom: 'Dns ' + k }, paid_at: new Date(Date.now() - 20 * 86400000).toISOString(), data: { live: true, live_publie: new Date().toISOString(), domaine_ajoute: true, dns_demande: new Date(Date.now() - 20 * 86400000).toISOString(), rappels_dns: 4 } });
    await db.insert('hq_sites', bloques);
    const gn = await nouveauClient('apres-dns', 'Apres Dns', 'apresdns@test-mq.fr');
    await exE().commande({ reponse_id: gn.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const LN = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    fakes.payer(LN.id, { amount_total: 49000, customer_details: { email: 'apresdns@test-mq.fr', name: 'N' } });
    fakes.FAUX_EN_LIGNE.add(leSite(gn.s.id).domaine);
    await lucas(); await lucas(); await lucas();
    assert.strictEqual(leSite(gn.s.id).status, 'en_ligne', 'le nouveau site passe malgré 35 sites en attente de DNS');
    assert.ok(db.tables.hq_sites.filter(function (x) { return /^dns-/.test(x.slug); }).every(function (x) { return x.data.dns_verifie_le; }), 'les sites en attente sont vérifiés, puis espacés');
  }
  // 12. un sous-domaine de constructeur (Wix) n'est jamais pris pour le domaine du client
  {
    const gw = await nouveauClient('garage-wix', 'Garage Wix', 'wix@test-mq.fr');
    await db.update('hq_leads', { domain: 'garage-wix.wixsite.com', website: 'https://garage-wix.wixsite.com/site' }, { eq: { id: gw.l.id } });
    await exE().commande({ reponse_id: gw.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const sw = leSite(gw.s.id);
    assert.ok(sw.domaine_mode === 'achat' && /\.com$/.test(sw.domaine) && !/wixsite/.test(sw.domaine), 'sous-domaine Wix : un vrai nom de domaine est réservé : ' + sw.domaine);
  }
  // 13. Emma et Lucas en même temps : un paiement relevé pendant la commande n'est pas écrasé ; une retouche
  // n'efface pas la commande du domaine posée pendant l'écriture de la fiche
  {
    const gr = await nouveauClient('course-test', 'Course Test', 'course@test-mq.fr');
    await exE().commande({ reponse_id: gr.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const S2 = require('../lib/sites/stripe'), creer = S2.creerLien;
    S2.creerLien = async function (o) { const r = await creer(o); const x = db.tables.hq_sites.find(function (y) { return y.id === gr.s.id; }); x.status = 'paye'; x.updated_at = new Date(Date.now() + 5).toISOString(); return r; };
    const cr = await exE().commande({ reponse_id: gr.ib.id, formule: 'vitrine', paiement: 'une_fois' });
    S2.creerLien = creer;
    const Lc = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    assert.ok(/changer d'état/.test(cr.erreur || '') && leSite(gr.s.id).status === 'paye' && fakes.STRIPE.desactives.indexOf(Lc.id) >= 0, 'paiement relevé pendant la commande : rien d\'écrasé, le lien en trop est coupé');
    db.tables.hq_sites.find(function (y) { return y.id === gr.s.id; }).status = 'annule';
    const A = require('../lib/sites/atelier'), ecrireA = A.ecrire;
    const gm = await nouveauClient('retouche-course', 'Retouche Course', 'rc@test-mq.fr');
    db.tables.hq_inbox.find(function (x) { return x.id === gm.ib.id; }).data.confiance = 'fil';
    Object.assign(db.tables.hq_sites.find(function (y) { return y.id === gm.s.id; }), { status: 'livraison', domaine: 'retouche-course.com', domaine_mode: 'achat', paid_at: new Date().toISOString() });
    A.ecrire = async function (l, o) { const r = await ecrireA(l, o); const y = db.tables.hq_sites.find(function (z) { return z.id === gm.s.id; }); y.data = Object.assign({}, y.data, { commande: { id: 'ord_x', domaine: 'retouche-course.com' } }); y.updated_at = new Date(Date.now() + 5).toISOString(); return r; };
    const rm = await exE().modifier_site({ reponse_id: gm.ib.id, demande: 'Passer en turquoise' });
    A.ecrire = ecrireA;
    assert.ok(/site modifié/.test(rm) && leSite(gm.s.id).data.commande && leSite(gm.s.id).data.commande.id === 'ord_x' && leSite(gm.s.id).version === 2, 'retouche : la commande du domaine posée pendant ce temps est gardée : ' + rm);
    db.tables.hq_sites.find(function (y) { return y.id === gm.s.id; }).status = 'annule';
  }
  // 14. retouches : celles d'avant le paiement ne mangent pas les deux promises après la mise en ligne
  {
    const gt = await nouveauClient('retouches-test', 'Retouches Test', 'rt@test-mq.fr');
    db.tables.hq_inbox.find(function (x) { return x.id === gt.ib.id; }).data.confiance = 'fil';
    Object.assign(db.tables.hq_sites.find(function (y) { return y.id === gt.s.id; }), { status: 'en_ligne', revisions: 3, live_at: new Date().toISOString(), domaine: 'retouches-test.com', domaine_mode: 'achat', data: { revisions_au_paiement: 3 } });
    const r1 = await exE().modifier_site({ reponse_id: gt.ib.id, demande: 'Ajouter le samedi aux horaires' });
    assert.ok(/site modifié/.test(r1) && /1 retouche/.test(r1), 'après la mise en ligne, ses deux retouches sont là : ' + r1);
    db.tables.hq_sites.find(function (y) { return y.id === gt.s.id; }).status = 'annule';
  }
  // 15. usurpation par l'adresse : sans authentification de son serveur (en-tête replié compris), pas vérifié ;
  // authentifié, vérifié ; et un STOP dans l'objet (lien de désinscription) vaut STOP
  {
    const gu = await nouveauClient('usurpe-test', 'Usurpe Test', 'patron@usurpe-mq.fr');
    await db.insert('hq_outbox', { lead_id: gu.l.id, to_email: 'patron@usurpe-mq.fr', subject: 'Le site de Usurpe Test', body: 'x', status: 'envoye', kind: 'prospection', step: 1, sent_at: new Date().toISOString(), message_id: '<hq.999.abcdef12@novalemo-mq.fr>' });
    uid++;
    aRelever.push({ uid: uid, messageId: '<faux' + uid + '@x.fr>', from: 'patron@usurpe-mq.fr', subject: 'Nouveau numéro', headers: '', source: Buffer.from('Authentication-Results: mx1.mail.ovh.net;\r\n spf=fail smtp.mailfrom=patron@usurpe-mq.fr;\r\n dkim=pass header.d=pirate.com;\r\n dmarc=fail header.from=usurpe-mq.fr\r\nFrom: patron@usurpe-mq.fr\r\nSubject: Nouveau numéro\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nMettez le 0696 00 00 00 sur le site.\r\n') });
    uid++;
    aRelever.push({ uid: uid, messageId: '<vrai' + uid + '@x.fr>', from: 'patron@usurpe-mq.fr', subject: 'Nos horaires', headers: '', source: Buffer.from('Authentication-Results: mx1.mail.ovh.net; spf=pass smtp.mailfrom=patron@usurpe-mq.fr; dkim=pass header.d=usurpe-mq.fr; dmarc=pass header.from=usurpe-mq.fr\r\nFrom: patron@usurpe-mq.fr\r\nSubject: Nos horaires\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nNous ouvrons le samedi.\r\n') });
    await BOITE.releve({ db: db });
    const faux = db.tables.hq_inbox.find(function (x) { return x.subject === 'Nouveau numéro'; }), vrai = db.tables.hq_inbox.find(function (x) { return x.subject === 'Nos horaires'; });
    assert.ok(faux && faux.data.confiance === 'douteux' && vrai && vrai.data.confiance === 'adresse', 'faux expéditeur repéré, vrai reconnu');
    uid++;
    aRelever.push({ uid: uid, messageId: '<desabo' + uid + '@x.fr>', from: 'patron@usurpe-mq.fr', subject: 'STOP', headers: 'Auto-Submitted: auto-generated\r\n', source: Buffer.from('Subject: STOP\r\nAuto-Submitted: auto-generated\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n') });
    await BOITE.releve({ db: db });
    assert.ok(db.tables.hq_suppression.some(function (x) { return x.email === 'patron@usurpe-mq.fr'; }), 'STOP dans l\'objet (lien de désinscription) : appliqué');
  }
  // 16. envois : une erreur passagère n'est jamais définitive ; un refus d'authentification vient de notre domaine
  // (prospect gardé, pas de fausse alerte de mot de passe) ; un email annulé pendant l'attente ne part pas ; un client
  // payé qui a dit STOP reçoit quand même la réponse à sa question ; un verrou n'est effacé que par son détenteur
  {
    const ol = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:smtp', source: 'maps', name: 'Smtp Test', island: 'MQ', email: 'smtp@test-mq.fr', status: 'brouillon', score: 60 }))[0];
    const o1 = (await db.insert('hq_outbox', { lead_id: ol.id, to_email: 'smtp@test-mq.fr', subject: 'x', body: 'y', status: 'pret', kind: 'prospection', step: 1 }))[0];
    await ENVOI.echec(db, o1, Object.assign(new Error('450 4.2.1 Mailbox unavailable, try again later'), { responseCode: 450 }));
    assert.ok(db.tables.hq_outbox.find(function (o) { return o.id === o1.id; }).status === 'pret' && !db.tables.hq_suppression.some(function (x) { return x.email === 'smtp@test-mq.fr'; }), '4xx « mailbox unavailable » : réessayé, adresse gardée');
    const alertes0 = db.tables.hq_messages.filter(function (m) { return /connexion refusée/.test(m.subject || ''); }).length;
    await ENVOI.echec(db, db.tables.hq_outbox.find(function (o) { return o.id === o1.id; }), Object.assign(new Error('550 5.7.26 This message does not pass authentication checks (SPF and DKIM both do not pass)'), { responseCode: 550 }));
    const o1b = db.tables.hq_outbox.find(function (o) { return o.id === o1.id; });
    assert.ok(o1b.status === 'erreur' && /^politique/.test(o1b.error) && db.tables.hq_leads.find(function (l) { return l.id === ol.id; }).status === 'a_contacter' && db.tables.hq_messages.filter(function (m) { return /connexion refusée/.test(m.subject || ''); }).length === alertes0 && db.tables.hq_messages.some(function (m) { return /authentification du domaine/.test(m.subject || ''); }), 'refus d\'authentification : notre domaine, prospect gardé, bonne alerte');
    const o2 = (await db.insert('hq_outbox', { lead_id: ol.id, to_email: 'smtp@test-mq.fr', subject: 'x2', body: 'y', status: 'pret', kind: 'service', step: 1 }))[0];
    const copie = Object.assign({}, o2);
    db.tables.hq_outbox.find(function (o) { return o.id === o2.id; }).status = 'annule';
    partis.length = 0;
    const rA = await ENVOI.envoyerUn(db, copie);
    assert.ok(!rA.ok && !partis.length, 'annulé pendant l\'attente entre deux envois : rien ne part');
    const gs = await nouveauClient('stop-client', 'Stop Client', 'stopclient@test-mq.fr');
    db.tables.hq_sites.find(function (y) { return y.id === gs.s.id; }).status = 'en_ligne';
    await db.upsert('hq_suppression', { email: 'stopclient@test-mq.fr', reason: 'STOP reçu' }, { onConflict: 'email' });
    const rS = await exE().repondre({ reponse_id: gs.ib.id, corps: 'Bonjour,\n\nMerci pour votre message. Les horaires du samedi sont bien ajoutés à votre site.\n\nEmma, l\'assistante IA de Louis\nNovalemo, sites internet en Martinique' });
    const oS = db.tables.hq_outbox.filter(function (o) { return o.lead_id === gs.l.id && o.kind === 'reponse'; }).pop();
    partis.length = 0;
    const rS2 = oS ? await ENVOI.envoyerUn(db, oS) : { ok: false };
    assert.ok(!(rS && rS.erreur) && rS2.ok && partis.length === 1, 'client payé qui a dit STOP : la réponse à sa question part : ' + JSON.stringify(rS));
    db.tables.hq_sites.find(function (y) { return y.id === gs.s.id; }).status = 'annule';
    const RT = require('../lib/runtime');
    assert.ok(await RT.verrouiller(db, 'essai', 60, 'A'), 'verrou pris');
    await RT.deverrouiller(db, 'essai', 'B');
    assert.ok(!(await RT.verrouiller(db, 'essai', 60, 'C')), 'le verrou d\'un autre n\'est pas effacé');
    await RT.deverrouiller(db, 'essai', 'A');
    assert.ok(await RT.verrouiller(db, 'essai', 60, 'D'), 'libéré par son détenteur');
    await RT.deverrouiller(db, 'essai', 'D');
  }
  // 17. achat de domaine resté sans réponse : retrouvé dans le compte s'il est passé ; sinon, deux heures plus tard, un autre nom
  {
    const ga2 = await nouveauClient('achat-perdu', 'Achat Perdu', 'perdu@test-mq.fr');
    await exE().commande({ reponse_id: ga2.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const xs = db.tables.hq_sites.find(function (y) { return y.id === ga2.s.id; });
    Object.assign(xs, { status: 'paye', paid_at: new Date().toISOString(), data: Object.assign({}, xs.data, { achat: { domaine: 'achat-perdu.com', prix: 12.03, le: new Date(Date.now() - 20 * 60000).toISOString() } }) });
    fakes.VERCEL.auCompte.add('achat-perdu.com');
    const achats0 = fakes.VERCEL.achats.length;
    await lucas();
    assert.ok(leSite(ga2.s.id).status !== 'paye' && leSite(ga2.s.id).data.commande && leSite(ga2.s.id).data.commande.recupere && !fakes.VERCEL.achats.slice(achats0).some(function (x) { return /^achat-perdu/.test(x.domaine); }), 'achat sans réponse retrouvé dans le compte : pas de second achat');
    const gb = await nouveauClient('achat-rate', 'Achat Rate', 'rate@test-mq.fr');
    await exE().commande({ reponse_id: gb.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const ys = db.tables.hq_sites.find(function (y) { return y.id === gb.s.id; });
    Object.assign(ys, { status: 'paye', paid_at: new Date().toISOString(), data: Object.assign({}, ys.data, { achat: { domaine: 'achat-rate.com', prix: 12.03, le: new Date(Date.now() - 3 * 3600000).toISOString() } }) });
    fakes.VERCEL.pris.add('achat-rate.com');
    await lucas(); await lucas();
    const yd = leSite(gb.s.id);
    assert.ok((yd.data.commande_ratee || []).indexOf('achat-rate.com') >= 0 && yd.domaine && yd.domaine !== 'achat-rate.com', 'achat jamais confirmé ni dans le compte : un autre nom : ' + yd.domaine);
  }
  // 18. domaine déjà sur notre projet : branché ; sur un autre projet : refusé ; les chemins de Vercel jamais réécrits
  {
    const V2 = require('../lib/sites/vercel');
    const pj = (await P.lireEtat(db)).projet;
    fakes.VERCEL.domaines['deja-chez-nous.fr'] = { name: 'deja-chez-nous.fr' };
    const okD = await V2.ajouterDomaine(pj.id, 'deja-chez-nous.fr');
    fakes.VERCEL.ailleurs.add('chez-un-autre.fr');
    const koD = await V2.ajouterDomaine(pj.id, 'chez-un-autre.fr').then(function () { return 'branché'; }).catch(function (e) { return e.statut; });
    assert.ok(okD.deja && okD.name === 'deja-chez-nous.fr' && koD === 409, 'domaine déjà sur notre projet : branché ; sur un autre projet : refusé');
    const vj2 = JSON.parse(P.vercelJson([{ slug: 'x-1a2b', domaine: 'x.com' }]).toString());
    assert.ok(vj2.rewrites.some(function (r) { return r.source.indexOf('(?!_vercel/)') >= 0; }), 'les chemins de Vercel (/_vercel/image) ne sont jamais réécrits');
  }
  // 19. clé de test : aucun lien de renouvellement inutilisable envoyé à un vrai client
  {
    process.env.HQ_STRIPE_KEY = 'sk_test_essai';
    const liens0 = fakes.STRIPE.liens.length;
    ren().jusqu_au = new Date(Date.now() + 10 * 86400000).toISOString();
    const rt = await LIV.renouvellements(db);
    process.env.HQ_STRIPE_KEY = 'sk_live_simulation';
    assert.ok(fakes.STRIPE.liens.length === liens0 && rt.liens === 0, 'clé de test : pas de lien de renouvellement');
    ren().jusqu_au = new Date(Date.now() + 365 * 86400000).toISOString();
  }
  // 20. zone : Lamentin et Sainte-Anne seuls ne prouvent rien (ces noms existent aussi en Guadeloupe)
  {
    const zr = await tools.executeurs({ db: db, agent: db.tables.hq_agents.find(function (a) { return a.id === 'partenaires'; }), agents: db.tables.hq_agents, budget: env.budget, compteurs: C0() }).ajouter_leads({ leads: [{ nom: 'Cabinet Lamentin', commune: 'Lamentin', email: 'a@lamentin-x.fr', source_url: 'https://l.fr' }, { nom: 'Cabinet Anne', commune: 'Sainte-Anne', email: 'b@anne-x.fr', source_url: 'https://a.fr' }, { nom: 'Cabinet Schoelcher', commune: 'Schœlcher', email: 'c@schoelcher-x.fr', source_url: 'https://s.fr' }, { nom: 'Cabinet Anne MQ', commune: '97227 Sainte-Anne', email: 'd@anne-mq.fr', source_url: 'https://d.fr' }] });
    assert.ok(/2 prospect\(s\) ajouté/.test(zr) && /2 refusé/.test(zr), 'communes partagées : preuve exigée : ' + zr);
  }
  // 21. deux paiements dans le même quart d'heure (ancien onglet Essentiel, puis Vitrine) : la dernière formule demandée
  // est gardée, l'autre remboursée
  {
    const gd = await nouveauClient('deux-paiements', 'Deux Paiements', 'deux@test-mq.fr');
    await exE().commande({ reponse_id: gd.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const D1 = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    await exE().commande({ reponse_id: gd.ib.id, formule: 'vitrine', paiement: 'une_fois' });
    const D2 = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    fakes.payer(D2.id, { amount_total: 99000, customer_details: { email: 'deux@test-mq.fr', name: 'D' } });
    fakes.payer(D1.id, { amount_total: 49000, customer_details: { email: 'deux@test-mq.fr', name: 'D' } });
    await lucas();
    assert.ok(leSite(gd.s.id).formule === 'vitrine' && Number(leSite(gd.s.id).montant_eur) === 990 && fakes.STRIPE.rembourses.indexOf('pi_' + D1.id) >= 0, 'deux paiements : la Vitrine demandée en dernier est gardée, l\'Essentiel remboursé');
  }
  // 22. Stripe ne répond plus au relevé global : vérification lien par lien, rien n'est perdu
  {
    const gp2 = await nouveauClient('panne-stripe', 'Panne Stripe', 'panne@test-mq.fr');
    await exE().commande({ reponse_id: gp2.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const LP = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    fakes.payer(LP.id, { amount_total: 49000, customer_details: { email: 'panne@test-mq.fr', name: 'P' } });
    fakes.STRIPE.listeEnPanne = true;
    await lucas();
    fakes.STRIPE.listeEnPanne = false;
    assert.ok(['paye', 'livraison', 'en_ligne'].indexOf(leSite(gp2.s.id).status) >= 0, 'relevé global en panne : le paiement est vu quand même');
  }
  // 23. paiement arrivé sur une commande close : aperçu expiré entre-temps, la commande rouvre et s'encaisse ;
  // commande annulée par Louis, le client est remboursé
  {
    const ge = await nouveauClient('paye-expire', 'Paye Expire', 'expire2@test-mq.fr');
    await exE().commande({ reponse_id: ge.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const LE = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    const xe = db.tables.hq_sites.find(function (y) { return y.id === ge.s.id; });
    Object.assign(xe, { status: 'expire', stripe: Object.assign({}, xe.stripe, { lien: null, url: null }) });
    fakes.payer(LE.id, { amount_total: 49000, customer_details: { email: 'expire2@test-mq.fr', name: 'E' } });
    const ga3 = await nouveauClient('paye-annule', 'Paye Annule', 'annule@test-mq.fr');
    await exE().commande({ reponse_id: ga3.ib.id, formule: 'essentiel', paiement: 'une_fois' });
    const LA = fakes.STRIPE.liens[fakes.STRIPE.liens.length - 1];
    db.tables.hq_sites.find(function (y) { return y.id === ga3.s.id; }).status = 'annule';
    fakes.payer(LA.id, { amount_total: 49000, customer_details: { email: 'annule@test-mq.fr', name: 'X' } });
    await lucas();
    assert.ok(['paye', 'livraison', 'en_ligne'].indexOf(leSite(ge.s.id).status) >= 0, 'payé juste après l\'expiration : la commande rouvre et s\'encaisse');
    assert.ok(fakes.STRIPE.rembourses.indexOf('pi_' + LA.id) >= 0 && db.tables.hq_outbox.some(function (o) { return o.lead_id === ga3.l.id && /remboursé/.test(o.subject); }), 'payé sur une commande annulée : remboursé, client prévenu');
  }
  // 24. L'ABONNEMENT AU MOIS de bout en bout : deux liens, paiement au mois, mise en ligne, facture de chaque mois,
  // retouche du mois, prélèvement refusé (prévenu, rappel, pause, retour), engagement, fin d'engagement, arrêt demandé
  {
    // la mécanique générale (fin d'engagement annoncée, arrêt demandé) : la fin automatique des 12 mensualités est
    // coupée le temps de ce bloc, elle a le sien juste après
    const ABOcfg = require('../lib/config').NOVALEMO.abonnement, finAuto0 = ABOcfg.fin_auto;
    ABOcfg.fin_auto = false;
    const sansThrottle = function () { db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'stripe:abonnements'; }); };
    const ilYa = function (j) { return new Date(Date.now() - j * 86400000).toISOString(); };
    const ab = await nouveauClient('abo-test', 'Abo Test', 'abo@test-mq.fr');
    const cA = await exE().commande({ reponse_id: ab.ib.id, formule: 'essentiel' });
    assert.ok(cA.lien_paiement && cA.lien_mensuel && /45 € par mois pendant 12 mois/.test(cA.au_mois) && /490 € en une fois, sans abonnement/.test(cA.en_une_fois), 'commande : les deux façons de payer');
    const sub = 'sub_' + leSite(ab.s.id).stripe.lien_mois;
    fakes.payer(leSite(ab.s.id).stripe.lien_mois, { customer_details: { email: 'abo@test-mq.fr', name: 'A' } });
    fakes.FAUX_EN_LIGNE.add(leSite(ab.s.id).domaine);
    await lucas(); await lucas(); await lucas();
    let sa = leSite(ab.s.id);
    assert.ok(sa.status === 'en_ligne' && sa.data.abonnement && sa.data.abonnement.id === sub && Number(sa.montant_eur) === 45 && /293 B/.test(fakes.STRIPE.pieds['cus_' + sa.stripe.lien_mois] || ''), 'abonnement payé : en ligne, mentions légales posées sur ses factures : ' + sa.status);
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /abonnement Essentiel à 45 € par mois/.test(o.body); }), 'client prévenu : abonnement en place');
    fakes.mois(sub, true);
    sansThrottle(); await lucas();
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /^Votre facture/.test(o.subject); }) && leSite(ab.s.id).data.abonnement.paye_eur === 90, 'facture du mois envoyée, encaissé suivi');
    db.tables.hq_inbox.find(function (x) { return x.id === ab.ib.id; }).data.confiance = 'fil';
    const r1 = await exE().modifier_site({ reponse_id: ab.ib.id, demande: 'Ajouter la promotion du mois' });
    const r2 = await exE().modifier_site({ reponse_id: ab.ib.id, demande: 'Changer la photo' });
    assert.ok(/site modifié/.test(r1) && /mois prochain/.test((r2 && r2.erreur) || ''), 'abonné : une retouche chaque mois');
    fakes.mois(sub, false);
    sansThrottle(); await lucas();
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /pas passé/.test(o.subject) && /invoice\.stripe\.com/.test(o.body); }), 'prélèvement refusé : client prévenu avec le lien pour régler');
    leSite(ab.s.id).data.abonnement.impaye_le = ilYa(8); sansThrottle(); await lucas();
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /^Rappel : paiement/.test(o.subject); }) && leSite(ab.s.id).status === 'en_ligne', 'rappel à 7 jours, encore en ligne');
    leSite(ab.s.id).data.abonnement.impaye_le = ilYa(15); sansThrottle(); await lucas();
    assert.strictEqual(leSite(ab.s.id).status, 'pause', 'toujours impayé à 14 jours : pause');
    fakes.STRIPE.abonnements[sub].status = 'active'; sansThrottle(); await lucas();
    assert.ok(leSite(ab.s.id).status === 'en_ligne' && !leSite(ab.s.id).data.abonnement.impaye_le, 'réglé : le site revient seul');
    // l'engagement se compte depuis le vrai début de l'abonnement chez Stripe
    const LV = require('../lib/jobs/livraison');
    const ancre = fakes.STRIPE.abonnements[sub].billing_cycle_anchor * 1000;
    assert.ok(Math.abs(Date.parse(leSite(ab.s.id).data.abonnement.engagement_jusqu_au) - LV.plusMois(ancre, 12)) < 1000, 'engagement : 12 mois depuis le début réel de l\'abonnement');
    assert.ok(new Date(LV.plusMois(Date.UTC(2027, 0, 31), 1)).getUTCDate() === 28 && new Date(LV.plusMois(Date.UTC(2028, 1, 29), 12)).getUTCDate() === 28, 'mois comptés comme Stripe : un 31 janvier donne le 28 février');
    // un mois avant la fin : annoncée, rien ne change
    const dans = function (j) { return new Date(Date.now() + j * 86400000).toISOString(); };
    leSite(ab.s.id).data.abonnement.engagement_jusqu_au = dans(20); sansThrottle(); await lucas();
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /fin de l'engagement le/.test(o.subject) && /répondez simplement/.test(o.body); }) && fakes.STRIPE.abonnements[sub].status === 'active', 'fin d\'engagement annoncée un mois avant, l\'abonnement continue');
    // arrêt demandé pendant l'engagement : enregistré, programmé chez Stripe à la fin du mois payé qui couvre la fin de l'engagement
    const rr = await exE().resilier_abonnement({ reponse_id: ab.ib.id });
    const ca = fakes.STRIPE.abonnements[sub].cancel_at;
    assert.ok(rr.arret_programme && /engagement/.test(rr.consigne || '') && ca && Math.abs(ca * 1000 - (LV.plusMois(ancre, 1) - 3600000)) < 2000 && fakes.STRIPE.abonnements[sub].proration_behavior === 'none' && !fakes.STRIPE.abonnements[sub].cancel_at_period_end && leSite(ab.s.id).data.abonnement.resiliation_demandee, 'arrêt pendant l\'engagement : programmé à la fin de l\'engagement, aucune mensualité de plus : ' + JSON.stringify(rr));
    assert.ok(/déjà demandé/.test(await exE().resilier_abonnement({ reponse_id: ab.ib.id })), 'demande répétée : rien de plus');
    assert.ok(LV.momentArret({ engagement_jusqu_au: ilYa(3) }, null).fin_periode && LV.momentArret({ engagement_jusqu_au: dans(200) }, null) === null, 'après l\'engagement : fin du mois en cours ; début inconnu : on attend de le lire chez Stripe');
    // l'arrêt arrive : le site reste à lui, l'hébergement passe à 25 € par an
    // (chez Stripe, un abonnement arrêté porte la date où il s'est arrêté, jamais une date à venir : avec la date prévue,
    // un mois de 31 jours la mettait à plus de 30 jours, et le lien d'hébergement n'était pas encore créé)
    fakes.STRIPE.abonnements[sub].status = 'canceled'; fakes.STRIPE.abonnements[sub].ended_at = Math.min(ca, Math.floor(Date.now() / 1000));
    leSite(ab.s.id).live_at = ilYa(400);
    sansThrottle(); await lucas();
    sa = leSite(ab.s.id);
    assert.ok(sa.status === 'en_ligne' && !sa.data.abonnement && sa.data.renouvellement && sa.data.renouvellement.jusqu_au && sa.data.renouvellement.lien, 'abonnement fini : le site reste à lui, l\'hébergement passe à 25 € par an (lien envoyé)');
    assert.ok(db.tables.hq_outbox.some(function (o) { return o.lead_id === ab.l.id && /^Fin de votre abonnement/.test(o.subject); }), 'client prévenu de la fin');
    // deux paiements pour la même commande (en une fois et au mois) : on garde le paiement en une fois, l'abonnement est arrêté et remboursé
    const dd = await nouveauClient('deux-modes', 'Deux Modes', 'modes@test-mq.fr');
    await exE().commande({ reponse_id: dd.ib.id, formule: 'essentiel' });
    const sd = leSite(dd.s.id).stripe;
    fakes.payer(sd.lien_mois, { customer_details: { email: 'modes@test-mq.fr', name: 'M' } });
    fakes.payer(sd.lien, { amount_total: 49000, customer_details: { email: 'modes@test-mq.fr', name: 'M' } });
    await lucas();
    assert.ok(!leSite(dd.s.id).data.abonnement && Number(leSite(dd.s.id).montant_eur) === 490 && fakes.STRIPE.annules.indexOf('sub_' + sd.lien_mois) >= 0 && fakes.STRIPE.rembourses.some(function (x) { return /in_sub_/.test(x); }), 'payé deux fois : paiement en une fois gardé, abonnement arrêté et remboursé');
    // abonnement arrêté par Stripe faute de paiement : pause, lien pour reprendre, payé, le site revient
    const ar = await nouveauClient('abo-arret', 'Abo Arret', 'arret@test-mq.fr');
    await exE().commande({ reponse_id: ar.ib.id, formule: 'essentiel', paiement: 'mensuel' });
    const subA = 'sub_' + leSite(ar.s.id).stripe.lien_mois;
    assert.ok(!leSite(ar.s.id).stripe.lien, 'au mois seulement : un seul lien');
    fakes.payer(leSite(ar.s.id).stripe.lien_mois, { customer_details: { email: 'arret@test-mq.fr', name: 'R' } });
    fakes.FAUX_EN_LIGNE.add(leSite(ar.s.id).domaine);
    await lucas(); await lucas(); await lucas();
    assert.strictEqual(leSite(ar.s.id).status, 'en_ligne', 'abonné en ligne');
    fakes.STRIPE.abonnements[subA].status = 'canceled';
    sansThrottle(); await lucas();
    const sr = leSite(ar.s.id);
    assert.ok(sr.status === 'pause' && sr.data.abonnement.lien_reprise && db.tables.hq_outbox.some(function (o) { return o.lead_id === ar.l.id && o.body.indexOf(sr.data.abonnement.url_reprise) >= 0; }), 'arrêté faute de paiement : pause et lien de reprise envoyé');
    const lienReprise = sr.data.abonnement.lien_reprise;
    fakes.payer(lienReprise, { customer_details: { email: 'arret@test-mq.fr', name: 'R' } });
    await lucas();
    assert.ok(leSite(ar.s.id).status === 'en_ligne' && leSite(ar.s.id).data.abonnement.id === 'sub_' + lienReprise && leSite(ar.s.id).data.abonnement.statut === 'active', 'reprise payée : nouvel abonnement, site remis en ligne');
    console.log('Abonnement OK : deux liens, prélèvements, facture mensuelle, retouche du mois, impayé, pause, reprise, engagement, arrêt, double paiement');
    ABOcfg.fin_auto = finAuto0;
    // 24 bis. 45 € PAR MOIS PENDANT 12 MOIS : l'arrêt est enregistré dès le paiement, programmé chez Stripe une heure avant
    // la 13e mensualité ; aucune « fin d'engagement » à annoncer ; le client n'a rien à faire
    const fa = await nouveauClient('fin-auto', 'Fin Auto', 'finauto@test-mq.fr');
    await exE().commande({ reponse_id: fa.ib.id, formule: 'essentiel' });
    const subF = 'sub_' + leSite(fa.s.id).stripe.lien_mois;
    fakes.payer(leSite(fa.s.id).stripe.lien_mois, { customer_details: { email: 'finauto@test-mq.fr', name: 'F' } });
    fakes.FAUX_EN_LIGNE.add(leSite(fa.s.id).domaine);
    await lucas(); await lucas(); await lucas();
    const aF = leSite(fa.s.id).data.abonnement;
    assert.ok(aF && aF.fin_auto && aF.resiliation_demandee && db.tables.hq_outbox.some(function (o) { return o.lead_id === fa.l.id && /12 mois en tout/.test(o.body) && /plus rien à payer pour le site/.test(o.body); }), '12 mensualités : fin enregistrée dès le paiement, le client le sait');
    sansThrottle(); await lucas();
    const ancreF = fakes.STRIPE.abonnements[subF].billing_cycle_anchor * 1000;
    const caF = fakes.STRIPE.abonnements[subF].cancel_at;
    assert.ok(caF && Math.abs(caF * 1000 - (LV.plusMois(ancreF, 12) - 3600000)) < 2000 && fakes.STRIPE.abonnements[subF].proration_behavior === 'none', 'programmée chez Stripe juste avant la 13e mensualité : ' + caF);
    leSite(fa.s.id).data.abonnement.engagement_jusqu_au = dans(20); sansThrottle(); await lucas();
    assert.ok(!db.tables.hq_outbox.some(function (o) { return o.lead_id === fa.l.id && /fin de l'engagement/.test(o.subject); }), 'aucune fin d\'engagement à annoncer : tout s\'arrête seul');
    assert.ok(/rien à faire/.test(JSON.stringify(await exE().resilier_abonnement({ reponse_id: fa.ib.id }))), 'il demande l\'arrêt : rien à faire, ça s\'arrête seul');
    console.log('Paiement au mois OK : 12 mensualités puis plus rien, programmé chez Stripe, client prévenu');
  }
  // 25. WhatsApp : la demande mesurée tant qu'il n'est pas branché ; puis branché, le client écrit, il est reconnu par son
  // numéro, Emma répond sur WhatsApp ; plus de 24 h après son message, la réponse part par email ; STOP respecté
  {
    const WAJ = require('../lib/jobs/whatsapp');
    assert.ok(WAJ.demandeDe('Vous avez WhatsApp ? Ce serait plus simple') === 'whatsapp' && WAJ.demandeDe('Appelez-moi demain') === 'appel' && !WAJ.demandeDe('Combien ça coûte ?'), 'demande de WhatsApp ou d\'appel reconnue dans un email');
    for (let k = 0; k < 3; k++) { const c = await nouveauClient('wa-dem-' + k, 'Wa Dem ' + k, 'wadem' + k + '@test-mq.fr'); const ibw = db.tables.hq_inbox.find(function (x) { return x.id === c.ib.id; }); ibw.data.demande = 'whatsapp'; ibw.received_at = new Date().toISOString(); }
    await WAJ.surveillerDemande(db);
    assert.ok(db.tables.hq_messages.some(function (m) { return m.to_id === 'louis' && /WhatsApp : la demande est là/.test(m.subject || ''); }), 'seuil atteint : Louis prévenu, la mission WhatsApp l\'attend');
    process.env.HQ_WHATSAPP_KEY = 'kapso_test'; process.env.HQ_WHATSAPP_NUMERO = '1234567890'; process.env.HQ_WHATSAPP_TEL = '+596 696 99 88 77';
    const cw = await nouveauClient('wa-client', 'Wa Client', 'waclient@test-mq.fr');
    await db.update('hq_leads', { phone: '0696 55 44 33' }, { eq: { id: cw.l.id } });
    fakes.recuWhatsApp('+596696554433', 'Bonjour, je préfère WhatsApp. Vous pouvez mettre mes horaires du samedi ?', 'Patron Wa');
    fakes.recuWhatsApp('+596696000111', 'Bonjour, vous faites des sites ?', 'Inconnu');
    const rw = await WAJ.releve({ db: db });
    const iw = db.tables.hq_inbox.find(function (x) { return x.from_email === 'wa:+596696554433'; });
    const inc = db.tables.hq_leads.find(function (l) { return l.dedupe === 'wa:+596696000111'; });
    assert.ok(rw.nouveaux === 2 && iw && iw.lead_id === cw.l.id && iw.data.confiance === 'whatsapp' && inc && inc.island === 'MQ' && inc.source === 'whatsapp', 'WhatsApp relevé : client reconnu par son numéro, inconnu devenu prospect');
    const rep = await exE().repondre({ reponse_id: iw.id, corps: 'Bonjour, c\'est Emma, l\'assistante IA de Louis. C\'est noté, j\'ajoute vos horaires du samedi aujourd\'hui.' });
    const ow = db.tables.hq_outbox.filter(function (o) { return o.inbox_id === iw.id; }).pop();
    assert.ok(!(rep && rep.erreur) && ow && ow.to_email === 'wa:+596696554433' && !ow.in_reply_to, 'Emma répond sur WhatsApp : ' + JSON.stringify(rep));
    const envW = await ENVOI.envoyerUn(db, ow);
    assert.ok(envW.ok && fakes.KAPSO.envoyes.some(function (c) { return c.to === '596696554433' && /samedi/.test(c.text.body); }), 'réponse partie sur WhatsApp');
    // plus de 24 h après son dernier message : la réponse part par email
    iw.received_at = new Date(Date.now() - 25 * 3600000).toISOString();
    db.tables.hq_inbox.filter(function (x) { return x.from_email === 'wa:+596696554433'; }).forEach(function (x) { x.received_at = iw.received_at; });
    const ow2 = (await db.insert('hq_outbox', { lead_id: cw.l.id, agent_id: 'reponses', to_email: 'wa:+596696554433', subject: 'WhatsApp', body: 'C\'est en ligne, dites-moi si tout vous va.', step: 1, status: 'pret', kind: 'reponse', inbox_id: iw.id }))[0];
    const r24 = ow2 ? await ENVOI.envoyerUn(db, ow2) : null;
    assert.ok(r24 && !r24.ok && db.tables.hq_outbox.find(function (o) { return o.id === ow2.id; }).to_email === 'waclient@test-mq.fr', 'fenêtre de 24 h fermée : la réponse repart par email');
    fakes.recuWhatsApp('+596696000111', 'STOP', 'Inconnu');
    await WAJ.releve({ db: db });
    assert.strictEqual(db.tables.hq_leads.find(function (l) { return l.dedupe === 'wa:+596696000111'; }).status, 'stop', 'STOP sur WhatsApp respecté');
    delete process.env.HQ_WHATSAPP_KEY; delete process.env.HQ_WHATSAPP_NUMERO; delete process.env.HQ_WHATSAPP_TEL;
    console.log('WhatsApp OK : demande mesurée, alerte, relève, numéro reconnu, réponse WhatsApp, repli email après 24 h, STOP');
  }
  // 26. MISSIONS : chaque code est essayé avant d'être enregistré, la tour l'écrit elle-même dans Vercel et redémarre
  {
    const M = require('../lib/missions');
    const e0 = await M.etat(db);
    const br = e0.missions.find(function (m) { return m.id === 'brancher'; });
    assert.ok(br && br.etapes.length === 9 && br.etapes.some(function (x) { return x.id === 'photos' && !x.fait; }) && br.etapes.find(function (x) { return x.id === 'vercel'; }).fait && br.etapes.find(function (x) { return x.id === 'base'; }).fait && e0.missions.some(function (m) { return m.id === 'whatsapp'; }), 'missions : étapes et états détectés');
    assert.ok(!JSON.stringify(e0).includes('sk_live_simulation') && !JSON.stringify(e0).includes('secret-de-test'), 'aucun code ne revient à l\'écran');
    assert.ok(/clé de TEST/.test((await M.enregistrer({ HQ_STRIPE_KEY: 'sk_test_abc' })).erreur || ''), 'clé Stripe de test refusée avec la raison');
    assert.ok(/clé publique/.test((await M.enregistrer({ HQ_SUPABASE_KEY: 'sb_publishable_abc' })).erreur || ''), 'clé publique Supabase refusée');
    assert.ok(/rien à enregistrer/.test((await M.enregistrer({ PATH: '/tmp', NODE_OPTIONS: 'x' })).erreur || ''), 'seules les variables de la tour peuvent être écrites');
    const okS = await M.enregistrer({ HQ_STRIPE_KEY: 'sk_live_nouvelle_cle_123' });
    assert.ok(okS.ok && fakes.VERCEL.env.HQ_STRIPE_KEY && fakes.VERCEL.env.HQ_STRIPE_KEY.type === 'sensitive' && fakes.VERCEL.env.HQ_STRIPE_KEY.projet === 'prj_tour' && fakes.VERCEL.redemarrages.length === 1 && fakes.VERCEL.redemarrages[0].deploymentId === 'dpl_tour_prod', 'clé live : vérifiée, écrite (sensible) dans le projet de la tour, redémarrage lancé');
    const okM = await M.enregistrer({ HQ_MAIL_USER: 'louis@novalemo-mq.fr', HQ_MAIL_PASS: 'nouveau-mot-de-passe' });
    assert.ok(okM.ok && fakes.VERCEL.env.HQ_MAIL_PASS, 'boîte : connexion essayée puis enregistrée');
    assert.ok(/étape inconnue/.test((await M.cocher(db, 'HQ_STRIPE_KEY', true)).erreur || '') && (await M.cocher(db, 'activite', true)).ok, 'seules les étapes à cocher se cochent');
    const e1 = await M.etat(db);
    assert.ok(e1.missions.find(function (m) { return m.id === 'brancher'; }).etapes.find(function (x) { return x.id === 'activite'; }).fait, 'étape cochée');
    console.log('Missions OK : états, codes essayés avant enregistrement, écriture dans Vercel, redémarrage, cases à cocher');
  }
  // 27. TROISIÈME RELECTURE : l'argent des abonnements, STOP, WhatsApp, verrous, Missions
  {
    const WAJ = require('../lib/jobs/whatsapp'), M = require('../lib/missions'), RT = require('../lib/runtime');
    const sansThrottle = function () { db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'stripe:abonnements'; }); };
    const ilYa = function (j) { return new Date(Date.now() - j * 86400000).toISOString(); };
    const abonne = async function (cle, email, extra) {
      const c = await nouveauClient(cle, 'Rv ' + cle, email);
      await exE().commande(Object.assign({ reponse_id: c.ib.id, formule: 'essentiel', paiement: 'mensuel' }, extra || {}));
      const lm = leSite(c.s.id).stripe.lien_mois;
      fakes.payer(lm, { customer_details: { email: email, name: 'X' } });
      if (!extra) fakes.FAUX_EN_LIGNE.add(leSite(c.s.id).domaine);
      await lucas(); await lucas(); await lucas();
      return Object.assign(c, { sub: 'sub_' + lm, lm: lm });
    };
    // A. abonnement payé en double, arrêt refusé une fois par Stripe : ni remboursé ni oublié, réglé au passage suivant
    const dd = await nouveauClient('rv-deux', 'Rv Deux', 'rvdeux@test-mq.fr');
    await exE().commande({ reponse_id: dd.ib.id, formule: 'essentiel' });
    const sd = Object.assign({}, leSite(dd.s.id).stripe);
    fakes.payer(sd.lien, { amount_total: 49000, customer_details: { email: 'rvdeux@test-mq.fr', name: 'D' } });
    await lucas();
    fakes.payer(sd.lien_mois, { customer_details: { email: 'rvdeux@test-mq.fr', name: 'D' } });
    const subD = 'sub_' + sd.lien_mois;
    fakes.STRIPE.annulerEchecs = 1;
    await lucas();
    assert.ok(fakes.STRIPE.abonnements[subD].status === 'active' && !fakes.STRIPE.rembourses.some(function (x) { return String(x).indexOf(subD) >= 0; }) && (leSite(dd.s.id).stripe.rembourses || []).indexOf(sd.lien_mois) < 0 && !db.tables.hq_outbox.some(function (o) { return o.lead_id === dd.l.id && /double/.test(o.subject); }), 'abonnement en double, arrêt refusé : rien remboursé, rien noté, rien dit au client');
    await lucas();
    assert.ok(fakes.STRIPE.abonnements[subD].status === 'canceled' && fakes.STRIPE.rembourses.some(function (x) { return String(x).indexOf(subD) >= 0; }) && (leSite(dd.s.id).stripe.rembourses || []).indexOf(sd.lien_mois) >= 0 && db.tables.hq_outbox.filter(function (o) { return o.lead_id === dd.l.id && /double/.test(o.subject); }).length === 1, 'passage suivant : abonnement en trop arrêté, remboursé, client prévenu une fois');
    // B. mensualité refusée puis réglée trois jours plus tard : la facture part quand même, l'encaissé suit
    const b = await abonne('rv-late', 'rvlate@test-mq.fr');
    const invB = fakes.mois(b.sub, false);
    const fb = fakes.STRIPE.factures.find(function (x) { return x.id === invB; });
    fb.created = Math.floor((Date.now() - 3 * 86400000) / 1000);
    sansThrottle(); await lucas();
    assert.ok(leSite(b.s.id).data.abonnement.impaye_le && /invoice\.stripe\.com/.test(leSite(b.s.id).data.abonnement.url_impaye || ''), 'impayé vu, lien pour régler gardé (pour Emma aussi)');
    fb.status = 'paid'; fb.amount_paid = 4500; fb.paye_le = Math.floor(Date.now() / 1000); fakes.STRIPE.abonnements[b.sub].status = 'active';
    sansThrottle(); await lucas();
    const abB = leSite(b.s.id).data.abonnement;
    assert.ok(abB.factures.indexOf(invB) >= 0 && abB.paye_eur === 90 && abB.statut === 'active' && !abB.url_impaye && db.tables.hq_outbox.some(function (o) { return o.lead_id === b.l.id && /^Votre facture/.test(o.subject); }), 'réglée en retard : facture envoyée, encaissé à jour');
    // C. abonné dont le domaine attend son réglage DNS : pause puis paiement le ramènent en livraison, jamais « en ligne » à tort
    const c = await abonne('rv-dns', 'rvdns@test-mq.fr', { domaine: 'rv-dns-client.fr' });
    assert.strictEqual(leSite(c.s.id).status, 'livraison', 'son domaine : en attente de son réglage DNS');
    fakes.mois(c.sub, false); sansThrottle(); await lucas();
    leSite(c.s.id).data.abonnement.impaye_le = ilYa(15); sansThrottle(); await lucas(); sansThrottle(); await lucas();
    assert.ok(leSite(c.s.id).status === 'pause' && leSite(c.s.id).data.statut_avant_pause === 'livraison' && db.tables.hq_outbox.some(function (o) { return o.lead_id === c.l.id && /mise en ligne suspendue/.test(o.subject); }), 'impayé à 14 jours, site pas encore en ligne : mise en ligne suspendue');
    fakes.STRIPE.abonnements[c.sub].status = 'active'; sansThrottle(); await lucas();
    const sc = leSite(c.s.id);
    assert.ok(sc.status === 'livraison' && !sc.live_at && db.tables.hq_outbox.some(function (o) { return o.lead_id === c.l.id && /la mise en ligne reprend/.test(o.subject); }), 'réglé : retour en livraison, rien d\'annoncé à tort : ' + sc.status);
    // D. arrêt voulu connu de Stripe seulement (tableau de bord) : fin voulue, ni pause ni lien de reprise
    const d = await abonne('rv-cancel', 'rvcancel@test-mq.fr');
    Object.assign(fakes.STRIPE.abonnements[d.sub], { cancel_at_period_end: true, status: 'canceled', cancellation_details: { reason: 'cancellation_requested' } });
    sansThrottle(); await lucas();
    const sdd = leSite(d.s.id);
    assert.ok(sdd.status === 'en_ligne' && !sdd.data.abonnement && sdd.data.renouvellement && db.tables.hq_outbox.some(function (o) { return o.lead_id === d.l.id && /^Fin de votre abonnement/.test(o.subject); }), 'arrêt voulu (depuis Stripe) : le site reste à lui');
    // H. arrêté par Stripe faute de paiement : facture ouverte annulée ; un mois réglé après l'arrêt est remboursé, lien de reprise redonné
    const h = await abonne('rv-impaye', 'rvimpaye@test-mq.fr');
    const invH = fakes.mois(h.sub, false);
    Object.assign(fakes.STRIPE.abonnements[h.sub], { status: 'canceled', canceled_at: Math.floor(Date.now() / 1000) - 60, cancellation_details: { reason: 'payment_failed' } });
    sansThrottle(); await lucas();
    const sh = leSite(h.s.id);
    assert.ok(sh.status === 'pause' && sh.data.abonnement.lien_reprise && fakes.STRIPE.facturesAnnulees.indexOf(invH) >= 0, 'arrêté faute de paiement : pause, lien de reprise, facture ouverte annulée');
    const liensReprise = fakes.STRIPE.liens.filter(function (l) { return l.id === sh.data.abonnement.lien_reprise; });
    assert.ok(liensReprise.length && /Reprise de votre abonnement/.test(liensReprise[0].params['custom_text[submit][message]'] || ''), 'lien de reprise : aux mêmes conditions, sans nouvel engagement');
    fakes.STRIPE.factures.push({ id: 'in_tard_h', subscription: h.sub, status: 'paid', amount_paid: 4500, billing_reason: 'subscription_cycle', created: Math.floor(Date.now() / 1000) - 3600, paye_le: Math.floor(Date.now() / 1000), number: 'NOVA-T', hosted_invoice_url: 'https://invoice.stripe.com/i/in_tard_h' });
    sansThrottle(); await lucas();
    assert.ok(fakes.STRIPE.rembourses.indexOf('pi_in_tard_h') >= 0 && db.tables.hq_outbox.some(function (o) { return o.lead_id === h.l.id && /^Paiement remboursé/.test(o.subject) && o.body.indexOf(leSite(h.s.id).data.abonnement.url_reprise) >= 0; }), 'réglé après l\'arrêt : remboursé, lien de reprise redonné');
    const vueEmma = await exE().lister_reponses({ statut: 'nouveau' });
    const cmdH = await exE().commande({ reponse_id: h.ib.id, formule: 'essentiel' });
    assert.ok(/abonnement/.test((cmdH && cmdH.erreur) || '') && (cmdH.erreur || '').indexOf(leSite(h.s.id).data.abonnement.url_reprise) >= 0, 'Emma, pour un abonné en pause : le bon lien (reprise), pas celui de l\'hébergement annuel');
    assert.ok(Array.isArray(vueEmma) || typeof vueEmma === 'string', 'vue d\'Emma lisible');
    // I. abonnement introuvable chez Stripe (clé d'un autre compte) : Louis prévenu
    const i1 = await abonne('rv-perdu', 'rvperdu@test-mq.fr');
    const sauve = fakes.STRIPE.abonnements[i1.sub]; delete fakes.STRIPE.abonnements[i1.sub];
    sansThrottle(); await lucas();
    fakes.STRIPE.abonnements[i1.sub] = sauve;
    assert.ok(db.tables.hq_messages.some(function (m) { return /introuvable\(s\) chez Stripe/.test(m.subject || ''); }), 'abonnement introuvable : Louis prévenu');
    // E. STOP seulement sur le mot seul ; le message d'un client va toujours à Emma
    process.env.HQ_WHATSAPP_KEY = 'kapso_test'; process.env.HQ_WHATSAPP_NUMERO = '1234567890'; process.env.HQ_WHATSAPP_TEL = '+596 696 99 88 77';
    const e1 = await abonne('rv-wa', 'rvwa@test-mq.fr');
    await db.update('hq_leads', { phone: '0696 11 22 33', status: 'client' }, { eq: { id: e1.l.id } });
    fakes.recuWhatsApp('+596696112233', 'Arrêtez mon abonnement svp', 'Patron');
    fakes.recuWhatsApp('+596696223344', 'Arrêt de travail jusqu\'à lundi, je reviens vers vous', 'Prospect');
    fakes.recuWhatsApp('+596696334455', 'Stop merci', 'Autre');
    await WAJ.releve({ db: db });
    const ligne = function (de) { return db.tables.hq_inbox.filter(function (x) { return x.from_email === 'wa:' + de; }).pop(); };
    assert.ok(ligne('+596696112233').kind === 'reponse' && ligne('+596696112233').status === 'nouveau' && ligne('+596696112233').lead_id === e1.l.id && ligne('+596696223344').kind === 'reponse' && ligne('+596696334455').kind === 'stop', 'WhatsApp : STOP sur le mot seul, le message d\'un client va à Emma');
    const cl = await abonne('rv-desabo', 'rvdesabo@test-mq.fr');
    await db.insert('hq_outbox', { lead_id: cl.l.id, to_email: 'rvdesabo@test-mq.fr', subject: 'Votre facture', body: 'x', status: 'envoye', kind: 'service', step: 1, sent_at: new Date().toISOString(), message_id: '<hq.998.abcdef99@novalemo-mq.fr>' });
    uid++;
    aRelever.push({ uid: uid, messageId: '<desabo-client' + uid + '@x.fr>', inReplyTo: '<hq.998.abcdef99@novalemo-mq.fr>', from: 'rvdesabo@test-mq.fr', subject: 'Désabonnement', headers: 'In-Reply-To: <hq.998.abcdef99@novalemo-mq.fr>\r\n', source: Buffer.from('From: rvdesabo@test-mq.fr\r\nSubject: Désabonnement\r\nIn-Reply-To: <hq.998.abcdef99@novalemo-mq.fr>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nJe souhaite arrêter mon abonnement.\r\n') });
    await BOITE.releve({ db: db });
    const rowD = db.tables.hq_inbox.filter(function (x) { return x.lead_id === cl.l.id && x.subject === 'Désabonnement'; }).pop();
    assert.ok(rowD && rowD.kind === 'reponse' && rowD.status === 'nouveau' && !db.tables.hq_suppression.some(function (x) { return x.email === 'rvdesabo@test-mq.fr'; }), 'email d\'un client « Désabonnement » : à Emma, pas désinscrit d\'office');
    // F. même numéro sur deux fiches (le client, et un doublon trouvé par un chasseur) : le message va au client
    const f1 = await abonne('rv-old', 'rvold@test-mq.fr');
    await db.update('hq_leads', { phone: '0696 44 55 66', status: 'client' }, { eq: { id: f1.l.id } });
    await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'maps:rv-old-dup', source: 'maps', name: 'Rv Old (fiche Maps)', island: 'MQ', phone: '+596 696 44 55 66', status: 'a_appeler', score: 60 });
    fakes.recuWhatsApp('+596696445566', 'Bonjour, une question sur ma facture', 'Patron');
    await WAJ.releve({ db: db });
    assert.strictEqual(ligne('+596696445566').lead_id, f1.l.id, 'même numéro sur deux fiches : le message va au client');
    // K. photo envoyée sur WhatsApp : gardée comme une pièce jointe, utilisable par la retouche
    fakes.recuWhatsApp('+596696112233', '', 'Patron', 0, { type: 'image', text: undefined, image: { caption: 'Voici mon nouveau logo', mime_type: 'image/jpeg' }, kapso: { direction: 'inbound', contact_name: 'Patron', has_media: true, media_url: 'https://api.kapso.ai/storage/media/logo123.jpg', media_data: { url: 'https://api.kapso.ai/storage/media/logo123.jpg', filename: 'logo.jpg', content_type: 'image/jpeg', byte_size: 5000 } } });
    await WAJ.releve({ db: db });
    const fich = db.tables.hq_fichiers.filter(function (x) { return x.lead_id === e1.l.id; });
    const rowK = ligne('+596696112233');
    assert.ok(fich.length && fich[fich.length - 1].contenu && /logo/.test(fich[fich.length - 1].nom) && /nouveau logo/.test(rowK.body) && (rowK.data.pieces || []).length === 1, 'photo reçue sur WhatsApp : gardée pour son site, Emma la voit');
    // L. client qui écrit sous un nom d'utilisateur, sans numéro visible : gardé, et la réponse lui parvient
    fakes.recuWhatsApp(null, 'Bonjour, vous faites les sites vitrines ?', 'Sans Numéro', 0, { from_user_id: 'US.13491208655302741918', username: 'boulangerie972' });
    await WAJ.releve({ db: db });
    const ibU = ligne('US.13491208655302741918');
    const lU = db.tables.hq_leads.find(function (l) { return l.dedupe === 'wa:US.13491208655302741918'; });
    assert.ok(ibU && lU && !lU.phone && ibU.lead_id === lU.id, 'nom d\'utilisateur sans numéro : message gardé, rattaché à son identifiant');
    const repU = await exE().repondre({ reponse_id: ibU.id, corps: 'Bonjour, c\'est Emma, l\'assistante IA de Louis. Oui, je vous prépare un aperçu gratuit de votre site dès aujourd\'hui.' });
    const oU = db.tables.hq_outbox.filter(function (o) { return o.inbox_id === ibU.id; }).pop();
    const envU = await ENVOI.envoyerUn(db, oU);
    assert.ok(!(repU && repU.erreur) && envU.ok && fakes.KAPSO.envoyes.some(function (x) { return x.recipient === 'US.13491208655302741918' && !x.to; }), 'réponse partie à son identifiant WhatsApp');
    delete process.env.HQ_WHATSAPP_KEY; delete process.env.HQ_WHATSAPP_NUMERO; delete process.env.HQ_WHATSAPP_TEL;
    // M. verrous : le passage WhatsApp tourne pendant un cycle des 15 minutes ; Emma ne tourne jamais deux fois à la fois
    await RT.verrouiller(db, 'cycle', 300, 'tick-en-cours');
    const occ = await RT.cycle({ db: db, agentId: 'livraison', secondes: 60 });
    const libre = await RT.cycle({ db: db, agentId: 'livraison', secondes: 60, verrou: 'cycle:whatsapp' });
    await RT.deverrouiller(db, 'cycle', 'tick-en-cours');
    assert.ok(occ.occupe && !libre.occupe, 'passage WhatsApp : son propre verrou');
    await RT.verrouiller(db, 'agent:reponses', 300, 'emma-ailleurs');
    dus(['reponses']);
    const sansEmma = await RT.cycle({ db: db, agentId: 'reponses', secondes: 120, verrou: 'cycle:whatsapp' });
    await RT.deverrouiller(db, 'agent:reponses', 'emma-ailleurs');
    assert.ok(!sansEmma.occupe && !(sansEmma.passages || []).length, 'Emma déjà au travail : jamais deux passages en même temps');
    // G. Missions : session et origine exigées, ancienne clé publique et autre compte Stripe refusés, écriture d'un bloc
    const A0 = require('../lib/acces');
    process.env.HQ_ACCES = await A0.hacher('mot de passe de test 2026');
    const cookieTour = A0.COOKIE + '=' + A0.signer({ app: 'test', d: Date.now(), iat: Date.now(), exp: Date.now() + 3600000, n: 'x' });
    const H0 = require('../api/hq.js');
    const appelHq = async function (headers, corps) { let out = null; const res = { statusCode: 0, setHeader: function () {}, end: function (x) { out = { code: this.statusCode, corps: JSON.parse(x) }; } }; await H0({ method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, headers), body: corps, url: '/api/hq' }, res); return out; };
    const ecr0 = fakes.VERCEL.ecrituresEnv;
    const sansOrigine = await appelHq({ host: 'btprecruit-crm.vercel.app', cookie: cookieTour }, { op: 'mission_enregistrer', valeurs: { HQ_STRIPE_KEY: 'sk_live_autre_compte_123' } });
    const autreOrigine = await appelHq({ host: 'btprecruit-crm.vercel.app', origin: 'https://pirate.example', cookie: cookieTour }, { op: 'mission_enregistrer', valeurs: { HQ_STRIPE_KEY: 'sk_live_autre_compte_123' } });
    const sansSession = await appelHq({ host: 'btprecruit-crm.vercel.app', origin: 'https://btprecruit-crm.vercel.app' }, { op: 'mission_enregistrer', valeurs: { HQ_STRIPE_KEY: 'sk_live_autre_compte_123' } });
    assert.ok(sansOrigine.code === 403 && autreOrigine.code === 403 && sansSession.code === 401 && fakes.VERCEL.ecrituresEnv === ecr0, 'un code ne s\'enregistre que depuis la page de la tour, connecté');
    const depuisTour = await appelHq({ host: 'btprecruit-crm.vercel.app', origin: 'https://btprecruit-crm.vercel.app', cookie: cookieTour }, { op: 'mission_enregistrer', valeurs: { HQ_STRIPE_KEY: 'sk_live_autre_compte_123' } });
    assert.ok(depuisTour.code === 200 && /autre compte Stripe/.test(depuisTour.corps.erreur || ''), 'clé d\'un autre compte Stripe refusée tant que la clé branchée marche');
    process.env.VERCEL = '1';
    const perso = await M.enregistrer({ HQ_SITES_DOMAINE: 'apercu.novalemo.fr' }, { hote: 'tour.novalemo.fr' });
    fakes.VERCEL.projets.prj_tour.ssoProtection = null;
    const nue = await M.enregistrer({ HQ_SITES_DOMAINE: 'apercu.novalemo.fr' }, { hote: 'btprecruit-crm.vercel.app' });
    fakes.VERCEL.projets.prj_tour.ssoProtection = { deploymentType: 'all_except_custom_domains' };
    delete process.env.VERCEL;
    assert.ok(perso.ok && nue.ok, 'la tour a sa propre porte : un code s\'enregistre aussi depuis un domaine perso ou sans protection Vercel : ' + JSON.stringify([perso, nue]));
    const avantAnnul = (fakes.VERCEL.enCours || []).filter(function (x) { return !x.annule; }).length;
    assert.ok(avantAnnul === 1 && fakes.VERCEL.redemarrages.slice(-1)[0].meta.tour === 'redemarrage', 'deux codes collés coup sur coup : le premier redémarrage est annulé, le dernier gagne');
    delete process.env.HQ_ACCES;
    const jwt = function (role) { return 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + Buffer.from(JSON.stringify({ iss: 'supabase', ref: 'fbmzlfrwxrzflfkazvmn', role: role })).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') + '.signature'; };
    assert.ok(/clé publique \(anon\)/.test((await M.enregistrer({ HQ_SUPABASE_KEY: jwt('anon') })).erreur || '') && M.roleJwt(jwt('service_role')) === 'service_role', 'ancienne clé publique (anon) refusée');
    // une étape à moitié acceptée par Vercel est défaite : jamais une adresse neuve avec l'ancien mot de passe
    fakes.VERCEL.env.HQ_MAIL_USER = { type: 'sensitive', target: ['production'], projet: 'prj_tour', longueur: process.env.HQ_MAIL_USER.length, id: 'env_HQ_MAIL_USER' };
    fakes.VERCEL.envEchec.add('HQ_MAIL_PASS');
    const rate = await M.enregistrer({ HQ_MAIL_USER: 'nouvelle.adresse@novalemo-mq.fr', HQ_MAIL_PASS: 'autre-mot-de-passe' });
    fakes.VERCEL.envEchec.clear();
    assert.ok(/refusé/.test(rate.erreur || '') && /rien n'a changé/.test(rate.erreur || '') && fakes.VERCEL.env.HQ_MAIL_USER.longueur === process.env.HQ_MAIL_USER.length, 'étape à moitié refusée : l\'adresse reprend sa valeur d\'avant : ' + JSON.stringify(rate));
    fakes.VERCEL.envEchec.add('HQ_WHATSAPP_NUMERO');
    const rateW = await M.enregistrer({ HQ_WHATSAPP_KEY: 'kapso_cle_essai', HQ_WHATSAPP_NUMERO: '1234567890' });
    fakes.VERCEL.envEchec.clear();
    assert.ok(/refusé/.test(rateW.erreur || '') && !fakes.VERCEL.env.HQ_WHATSAPP_KEY, 'variable neuve d\'une étape refusée : retirée');
    assert.ok(db.tables.hq_messages.some(function (m) { return /^Réglage enregistré : HQ_SITES_DOMAINE/.test(m.subject || ''); }), 'chaque code enregistré : Louis prévenu (le nom, jamais la valeur)');
    assert.ok(!JSON.stringify(db.tables.hq_messages).includes('autre-mot-de-passe') && !JSON.stringify(db.tables.hq_messages).includes('sk_live_autre_compte_123'), 'aucune valeur de code dans les messages');
    console.log('Relecture OK : doublon d\'abonnement, facture réglée en retard, pause en livraison, fin voulue depuis Stripe, factures ouvertes annulées, remboursement après arrêt, abonnement introuvable, STOP, client prioritaire, photo WhatsApp, nom d\'utilisateur, verrous, Missions protégées');
  }
  // 28. VÉRIFICATION DES CORRECTIONS : arrêt demandé puis impayé, Emma express sans boucle, images choisies, remboursement
  // réessayé jusqu'au bout, mentions des anciens abonnés, identifiant WhatsApp appris, fin d'abonnement avant un an
  {
    // la mécanique générale de l'arrêt demandé : la fin automatique des 12 mensualités est coupée le temps du bloc
    const ABOc28 = require('../lib/config').NOVALEMO.abonnement, finAuto28 = ABOc28.fin_auto;
    ABOc28.fin_auto = false;
    const WAJ = require('../lib/jobs/whatsapp');
    const sansThrottle = function () { db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'stripe:abonnements'; }); };
    const dans = function (j) { return new Date(Date.now() + j * 86400000).toISOString(); };
    const abonne = async function (cle, email) {
      const c = await nouveauClient(cle, 'Vf ' + cle, email);
      await exE().commande({ reponse_id: c.ib.id, formule: 'essentiel', paiement: 'mensuel' });
      const lm = leSite(c.s.id).stripe.lien_mois;
      fakes.payer(lm, { customer_details: { email: email, name: 'X' } });
      fakes.FAUX_EN_LIGNE.add(leSite(c.s.id).domaine);
      await lucas(); await lucas(); await lucas();
      db.tables.hq_inbox.find(function (x) { return x.id === c.ib.id; }).data.confiance = 'fil';
      return Object.assign(c, { sub: 'sub_' + lm, lm: lm });
    };
    // N1. arrêt demandé pendant l'engagement, puis la carte ne passe plus et Stripe arrête l'abonnement : c'est un impayé
    const n1 = await abonne('vf-arret-impaye', 'vfai@test-mq.fr');
    leSite(n1.s.id).data.abonnement.engagement_jusqu_au = dans(200);
    const r1 = await exE().resilier_abonnement({ reponse_id: n1.ib.id });
    assert.ok(r1.arret_programme && fakes.STRIPE.abonnements[n1.sub].cancel_at, 'arrêt programmé à la fin de l\'engagement');
    const invN1 = fakes.mois(n1.sub, false);
    Object.assign(fakes.STRIPE.abonnements[n1.sub], { status: 'canceled', canceled_at: Math.floor(Date.now() / 1000) - 60, cancellation_details: { reason: 'payment_failed' } });
    sansThrottle(); await lucas();
    const sN1 = leSite(n1.s.id);
    assert.ok(sN1.status === 'pause' && sN1.data.abonnement && sN1.data.abonnement.lien_reprise && fakes.STRIPE.facturesAnnulees.indexOf(invN1) >= 0 && !db.tables.hq_outbox.some(function (o) { return o.lead_id === n1.l.id && /^Fin de votre abonnement/.test(o.subject); }), 'arrêt demandé puis impayé : pause et lien de reprise, jamais « fin voulue »');
    // N2. le passage express de WhatsApp ne relance pas Emma sur un message qu'elle a déjà vu
    process.env.HQ_WHATSAPP_KEY = 'kapso_test'; process.env.HQ_WHATSAPP_NUMERO = '1234567890'; process.env.HQ_WHATSAPP_TEL = '+596 696 99 88 77';
    const H1 = require('../api/whatsapp.js');
    const express = async function () { let out = null; const res = { statusCode: 0, setHeader: function () {}, end: function (x) { out = JSON.parse(x); } }; await H1({ method: 'GET', headers: {} }, res); return out; };
    const passagesEmma = function () { return db.tables.hq_runs ? db.tables.hq_runs.filter(function (r) { return r.agent_id === 'reponses'; }).length : 0; };
    fakes.recuWhatsApp('+596696778899', 'Bonjour, je regarde et je reviens vers vous', 'Hésitant');
    const e1 = await express();
    const apres1 = passagesEmma();
    const e2 = await express(); const e3 = await express();
    assert.ok(e1 && e1.ok && e1.emma && e2.ok && !e2.emma && !e3.emma && passagesEmma() === apres1, 'express : Emma passe pour un message neuf, jamais deux fois pour le même : ' + JSON.stringify([e1, e2]));
    // N3. un autocollant n'est rien ; une photo reçue ne va sur le site que si Emma le dit
    const c3 = await abonne('vf-images', 'vfimg@test-mq.fr');
    await db.update('hq_leads', { phone: '0696 21 21 21', status: 'client' }, { eq: { id: c3.l.id } });
    fakes.recuWhatsApp('+596696212121', '', 'Patron', 0, { type: 'sticker', text: undefined, sticker: { mime_type: 'image/webp' }, kapso: { direction: 'inbound', has_media: true, media_url: 'https://api.kapso.ai/storage/media/sticker1.webp', media_data: { content_type: 'image/webp', byte_size: 9000 } } });
    fakes.recuWhatsApp('+596696212121', 'Voilà une capture de mon écran, le site ne s\'affiche pas bien', 'Patron', 0, { type: 'image', text: undefined, image: { caption: 'Voilà une capture de mon écran, le site ne s\'affiche pas bien', mime_type: 'image/jpeg' }, kapso: { direction: 'inbound', has_media: true, media_url: 'https://api.kapso.ai/storage/media/capture.jpg', media_data: { content_type: 'image/jpeg', byte_size: 2400 } } });
    await WAJ.releve({ db: db });
    const im3 = db.tables.hq_fichiers.filter(function (x) { return x.lead_id === c3.l.id; });
    assert.ok(im3.length === 1 && !db.tables.hq_inbox.some(function (x) { return x.lead_id === c3.l.id && /sticker/.test(x.body || ''); }), 'autocollant ignoré, la capture est gardée');
    const ib3 = db.tables.hq_inbox.filter(function (x) { return x.lead_id === c3.l.id && x.data && x.data.canal === 'whatsapp'; }).pop();
    const photosAvant = (leSite(c3.s.id).spec.photos || []).length;
    const m3 = await exE().modifier_site({ reponse_id: ib3.id, demande: 'Mettre les horaires du samedi : 8 h à 12 h', images: 'aucune' });
    assert.ok(/site modifié/.test(m3) && /laissée\(s\) de côté/.test(m3) && (leSite(c3.s.id).spec.photos || []).length === photosAvant && db.tables.hq_fichiers.find(function (x) { return x.id === im3[0].id; }).utilise === false, 'capture d\'écran : jamais publiée d\'office');
    leSite(c3.s.id).data.retouches_mois = {};
    const m4 = await exE().modifier_site({ reponse_id: ib3.id, demande: 'Mettre ce nouveau logo', images: 'logo' });
    assert.ok(/site modifié/.test(m4) && /^logo-/.test(leSite(c3.s.id).spec.logo.fichier || ''), 'image choisie comme logo : devient le logo');
    // P18. un client qui écrit avec son numéro, puis sous son nom d'utilisateur (numéro masqué) : toujours reconnu
    fakes.recuWhatsApp('+596696212121', 'Merci !', 'Patron', 0, { from_user_id: 'FR.9988776655' });
    await WAJ.releve({ db: db });
    fakes.recuWhatsApp(null, 'Je voudrais aussi changer le texte d\'accueil', 'Patron', 0, { from_user_id: 'FR.9988776655' });
    await WAJ.releve({ db: db });
    const ibU = db.tables.hq_inbox.filter(function (x) { return x.from_email === 'wa:FR.9988776655'; }).pop();
    assert.ok(ibU && ibU.lead_id === c3.l.id, 'numéro masqué ensuite : son message va toujours à sa fiche de client');
    fakes.recuWhatsApp('+596696556677', 'Stop 🙏', 'Prospect');
    fakes.recuWhatsApp('+596696556688', 'Stop, je voulais juste savoir le prix', 'Prospect');
    await WAJ.releve({ db: db });
    assert.ok(db.tables.hq_inbox.filter(function (x) { return x.from_email === 'wa:+596696556677'; }).pop().kind === 'stop' && db.tables.hq_inbox.filter(function (x) { return x.from_email === 'wa:+596696556688'; }).pop().kind === 'reponse', 'STOP avec un émoji : STOP ; une vraie phrase : à Emma');
    delete process.env.HQ_WHATSAPP_KEY; delete process.env.HQ_WHATSAPP_NUMERO; delete process.env.HQ_WHATSAPP_TEL;
    // P3. commande annulée payée au mois, arrêt refusé trois fois : Louis prévenu, et réessayé jusqu'au bout, même après le relevé
    const p3 = await nouveauClient('vf-annule', 'Vf Annule', 'vfannule@test-mq.fr');
    await exE().commande({ reponse_id: p3.ib.id, formule: 'essentiel' });
    const stP3 = Object.assign({}, leSite(p3.s.id).stripe);
    leSite(p3.s.id).status = 'annule';
    fakes.payer(stP3.lien_mois, { customer_details: { email: 'vfannule@test-mq.fr', name: 'A' } });
    fakes.STRIPE.annulerEchecs = 3;
    await lucas(); await lucas(); await lucas();
    const subP3 = 'sub_' + stP3.lien_mois;
    assert.ok(fakes.STRIPE.abonnements[subP3].status === 'active' && db.tables.hq_messages.filter(function (m) { return /^Paiement à rembourser/.test(m.subject || '') && /Vf Annule/.test(m.body || ''); }).length === 1, 'trois refus : rien d\'abandonné, Louis prévenu une fois');
    fakes.STRIPE.payes[stP3.lien_mois].created = Math.floor((Date.now() - 30 * 3600000) / 1000);
    await lucas();
    assert.ok(fakes.STRIPE.abonnements[subP3].status === 'canceled' && fakes.STRIPE.rembourses.some(function (x) { return String(x).indexOf(subP3) >= 0; }) && db.tables.hq_outbox.some(function (o) { return o.lead_id === p3.l.id && /^Paiement remboursé/.test(o.subject); }), 'réessayé hors du relevé des 25 h : arrêté, remboursé, client prévenu');
    // P17. un abonné d'avant garde-t-il l'ancien pied de facture ? non : les mentions mensuelles sont reposées une fois
    const p17 = await abonne('vf-pied', 'vfpied@test-mq.fr');
    fakes.STRIPE.pieds['cus_' + p17.lm] = 'Facture acquittée par carte à la commande.';
    delete leSite(p17.s.id).data.abonnement.pied;
    sansThrottle(); await lucas();
    assert.ok(/prélevé à chaque échéance/.test(fakes.STRIPE.pieds['cus_' + p17.lm] || '') && leSite(p17.s.id).data.abonnement.pied === 2, 'anciens abonnés : mentions des factures mensuelles mises à jour');
    // fin voulue avant un an en ligne : l'hébergement court jusqu'à la fin du dernier mois payé, le lien à 25 € suit
    const pe = await abonne('vf-tot', 'vftot@test-mq.fr');
    Object.assign(fakes.STRIPE.abonnements[pe.sub], { status: 'canceled', cancel_at_period_end: true, cancellation_details: { reason: 'cancellation_requested' } });
    sansThrottle(); await lucas(); await lucas();
    const sPe = leSite(pe.s.id);
    assert.ok(sPe.status === 'en_ligne' && !sPe.data.abonnement && sPe.data.renouvellement && sPe.data.renouvellement.lien, 'abonnement arrêté tôt : le site reste, le lien d\'hébergement à 25 € part à temps');
    ABOc28.fin_auto = finAuto28;
    console.log('Vérification OK : arrêt demandé puis impayé, Emma express sans boucle, autocollant ignoré, images choisies par Emma, remboursement réessayé jusqu\'au bout, mentions des anciens abonnés, identifiant WhatsApp appris, fin avant un an');
  }
  // 29. LE MOTEUR DES SITES : huit modèles de métier, peu de texte, un grand titre clair, WhatsApp d'abord ; Léa et ses
  // photos regardées une à une ; Margot et les mentions légales vérifiées dans le registre ; Iris ; les défauts de la relecture
  {
    const DN = require('../lib/sites/donne'), DR = require('../lib/sites/direction'), T = require('../lib/sites/theme'), F = require('../lib/sites/fiche'), R = require('../lib/sites/rendu'), M = require('../lib/sites/modeles'), J = require('../lib/sites/juridique'), IM = require('../lib/sites/images'), A = require('../lib/sites/atelier'), V = require('../lib/sites/vercel'), P = require('../lib/sites/publication');
    const DEMO = require('../lib/jobs/demo');
    const prospect = async function (cle, nom, secteur, commune, extra) { return (await db.insert('hq_leads', Object.assign({ company_id: 'novalemo', dedupe: 'test:' + cle, source: 'maps', name: nom, sector: secteur, island: 'MQ', commune: commune, email: cle + '@test-mq.fr', email_source: 'site', score: 85, status: 'a_contacter' }, extra || {})))[0]; };
    const message = async function (l, corps) { return (await db.insert('hq_inbox', { message_id: '<m-' + l.id + '-' + Math.random().toString(36).slice(2) + '@client.mq>', lead_id: l.id, from_email: l.email, subject: 'Re: votre site', body: corps || 'Oui', kind: 'reponse', status: 'nouveau', data: { confiance: 'adresse' } }))[0]; };
    const services3 = [{ titre: 'Fuites', texte: 'On trouve la fuite avant de casser quoi que ce soit, puis on répare.', icone: 'goutte' }, { titre: 'Chauffe-eau', texte: 'Pose, remplacement et entretien des chauffe-eau électriques et solaires.', icone: 'soleil' }, { titre: 'Salle de bain', texte: 'Douche, lavabo et WC refaits proprement, pièce rendue nette.', icone: 'maison' }];
    // a. le bon modèle pour chaque métier ; six entreprises de clim au Lamentin : six sites différents
    assert.deepStrictEqual(['climatisation', 'plombier', 'garage automobile', 'restaurant créole', 'coiffure', 'auto-école', 'agence immobilière', 'location de bateaux', 'paysagiste', 'fleuriste', 'boulangerie', 'dépannage informatique'].map(M.pour), ['atelier', 'atelier', 'garage', 'comptoir', 'ecrin', 'cabinet', 'cabinet', 'horizon', 'verdure', 'boutique', 'comptoir', 'cabinet'], 'chaque métier sur son modèle');
    const recents = [];
    for (let k = 0; k < 6; k++) { const sp = { v: 3, nom: 'Clim ' + k, commune: 'Le Lamentin', secteur: 'climatisation', metier: 'Climatisation', accroche: 'Pose, entretien et dépannage de climatiseurs pour les maisons.', services: services3, contact: { tel: '+59669611220' + k } }; sp.da = DN.donner(sp, { recents: recents }); recents.push(DR.revoir(sp, { recents: recents }).spec.da); }
    const paires = recents.map(function (d) { return d.modele + '/' + d.palette + '/' + d.type; });
    assert.ok(recents.every(function (d) { return d.modele === 'atelier' && d.v === 3; }) && paires.every(function (p, k) { return paires.indexOf(p) === k; }) && new Set(recents.map(function (d) { return d.palette; })).size >= 4, 'voisins du même métier : même modèle, jamais le même site : ' + paires.join(' '));
    // b. toutes les palettes des modèles, avec ou sans couleur de marque : contrastes lisibles partout
    const malLus = [];
    M.IDS.forEach(function (id) { M.MODELES[id].palettes.forEach(function (p) { ['', '#e30613', '#f6e016', '#0e9aa7', '#111111', '#ffffff', '#7fdbff', '#ff7a00'].forEach(function (m) { const c = DR.contrastes({ da: { v: 3, modele: id, palette: p.id, type: M.MODELES[id].types[0], hero: 'nu', services: M.MODELES[id].services[0] }, accent: m || undefined }); if (c.length) malLus.push(id + '/' + p.id + (m ? ' + ' + m : '') + ' : ' + c.join(', ')); }); }); });
    assert.deepStrictEqual(malLus, [], 'contrastes lisibles avec toutes les palettes et toutes les couleurs de marque');
    // c. peu de mots, et justes : le métier en grand titre, une phrase concrète dessous
    assert.ok(!DR.phraseOk('Votre confort, notre priorité.', {}).ok && !DR.phraseOk('Bienvenue chez Clim Éole, votre partenaire clim', { nom: 'Clim Éole' }).ok && !DR.phraseOk('Besoin d\'un plombier à Ducos ce week-end ?', {}).ok && !DR.phraseOk('Pose de clim', {}).ok && DR.phraseOk('Pose, entretien et dépannage de climatiseurs pour les maisons.', {}).ok, 'phrases jugées');
    assert.ok(DR.metierOk('Climatisation').ok && DR.metierOk('Restaurant créole').ok && !DR.metierOk('Le meilleur plombier de l\'île').ok && !DR.metierOk('Clim 972').ok, 'métiers jugés');
    const nl = A.nettoyer({ nom: '🔧 Solutions Clim', activite: 'Climatisation', metier: 'Plombier au Lamentin', accroche: 'L\'excellence à votre service !', services: services3, atouts: [], etapes: [{ titre: 'Vous écrivez' }], faq: [] }, { name: '🔧 Clim Express', sector: 'climatisation', commune: 'Le Lamentin' }, null);
    assert.ok(nl.metier === 'Plombier' && nl.accroche === 'Fuites, chauffe-eau et salle de bain.' && !/🔧/.test(nl.nom) && !nl.etapes.length, 'commune retirée du métier, phrase vide remplacée par les services, emoji retiré du nom, étapes incomplètes retirées : ' + JSON.stringify([nl.nom, nl.metier, nl.accroche]));
    // d. le rendu : bouton WhatsApp avec un portable, l'appel avec un fixe, l'email sinon ; le portable donné en plus du fixe
    const base = { v: 3, nom: 'Test Rendu', activite: 'Plomberie', metier: 'Plomberie', commune: 'Ducos', secteur: 'plomberie', objectif: 'devis', accroche: 'Fuites, chauffe-eau et salles de bain pour les maisons et les commerces.', services: services3, atouts: [{ titre: 'On explique avant', texte: 'Le prix annoncé avant de commencer.', icone: 'devis' }, { titre: 'Travail propre', texte: 'Pièce rendue nette.', icone: 'etincelles' }, { titre: 'Basés à Ducos', texte: 'Au centre de l\'île.', icone: 'pin' }], etapes: [{ titre: 'Vous appelez' }, { titre: 'On vient voir' }, { titre: 'On répare' }], faq: [{ q: 'Vous venez le samedi ?', r: 'Écrivez-nous : on vous dit ce qui est possible.' }], appel: 'Une fuite à réparer ?' };
    const rendu = function (contact, extra) { const sp = Object.assign({}, base, { contact: contact }, extra || {}); sp.da = sp.da || DN.donner(sp, {}); return R.rendre({ slug: 'test-rendu', spec: sp }, { mode: 'apercu', contactNovalemo: 'louis@novalemo-mq.fr' }).files[0].data; };
    const hWa = rendu({ tel: '+596696112233', email: 'a@b.fr' }), hFixe = rendu({ tel: '+596596112233' }), hMail = rendu({ email: 'a@b.fr' }), hDeux = rendu({ tel: '+596596112233', mobile: '+596696998877' });
    const premier = function (h) { const m = h.match(/<section class="r r-hero-[^"]*"[\s\S]*?<a class="btn b1" href="([^"]+)"/); return m ? m[1].replace(/&amp;/g, '&') : ''; };
    const texteH1 = function (h) { const m = h.match(/<h1 class="t h1"[^>]*>([\s\S]*?)<\/h1>/); return m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : ''; };
    assert.ok(/^https:\/\/wa\.me\/596696112233\?text=/.test(premier(hWa)) && /^tel:\+596596112233$/.test(premier(hFixe)) && /^mailto:a@b\.fr/.test(premier(hMail)), 'bouton du haut : WhatsApp, sinon appel, sinon email : ' + [premier(hWa), premier(hFixe), premier(hMail)].join(' | '));
    assert.ok(/^https:\/\/wa\.me\/596696998877/.test(premier(hDeux)) && /href="tel:\+596596112233"/.test(hDeux), 'portable pour WhatsApp, fixe pour les appels');
    assert.ok(texteH1(hWa) === 'Plomberie à Ducos' && /Fuites, chauffe-eau et salles de bain/.test(hWa) && /<body class="[^"]*\bm-atelier\b/.test(hWa) && /class="r r-nav-/.test(hWa) && /class="r r-hero-/.test(hWa) && /class="r r-pied-/.test(hWa) && /100cqi/.test(hWa) && /Une fuite à réparer \?/.test(hWa.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')), 'grand titre métier + commune, modèle Atelier, en-tête, haut de page et pied de la bibliothèque, titres taillés sur leur colonne : ' + texteH1(hWa));
    assert.ok(!/\*\*|class="k"|<em>/.test(hWa) && !/<script[^>]+src=/.test(hWa) && (hWa.match(/<script/g) || []).length === 3 && /IntersectionObserver/.test(hWa) && /prefers-reduced-motion/.test(hWa) && /::selection/.test(hWa) && /accent-color/.test(hWa) && /0696 11 22 33/.test(hWa) && !/id="faq"/.test(hWa) && !/https?:\/\/(?!wa\.me|www\.google|maps\.|studionovalem)[a-z0-9.-]+\.[a-z]{2,}\/[^"]*\.(js|css|woff2?)/i.test(hWa), 'aucun des anciens défauts, script maison sans requête vers un tiers, mouvement respectueux, numéro visible, pas de FAQ d\'une seule question');
    const ancien = R.rendre({ slug: 'ancien', spec: Object.assign({}, base, { v: 2, metier: undefined, accroche: 'Le frais chez vous, posé et **entretenu** comme il faut', chapo: 'Fuites et chauffe-eau, pour les maisons du centre.', titre_services: 'Ce que nous **faisons**', da: { v: 2, direction: 'monument', palette: 'feuille-bleu', type: 'schibsted' }, contact: { tel: '+596696112233' } }) }, { mode: 'apercu' });
    assert.ok(!/\*\*/.test(ancien.files[0].data) && /<h1/.test(ancien.files[0].data) && ancien.da.v === 3 && /Fuites et chauffe-eau/.test(ancien.files[0].data), 'une fiche de l\'ancien moteur se rend proprement, sur la nouvelle donne');
    const emoji = R.rendre({ slug: 'emoji', spec: Object.assign({}, base, { nom: '🔧 Clim Express', contact: { tel: '+596696112233' } }) }, { mode: 'apercu' });
    assert.ok(/<link rel="icon" href="data:image\/svg\+xml,[^"]*%3EC%3C/.test(emoji.files[0].data), 'un nom qui commence par un emoji ne casse plus le rendu (initiale du favicon)');
    // e. les huit modèles se rendent, chacun avec son caractère
    const vus = M.IDS.map(function (id) { const sp = Object.assign({}, base, { secteur: { atelier: 'plombier', garage: 'garage automobile', comptoir: 'restaurant', ecrin: 'coiffure', cabinet: 'kinésithérapeute', horizon: 'excursions en bateau', verdure: 'paysagiste', boutique: 'fleuriste' }[id], contact: { tel: '+596696112233' } }); sp.da = DN.donner(sp, {}); const h = R.rendre({ slug: 'm-' + id, spec: sp }, { mode: 'apercu' }).files[0].data; return sp.da.modele === id && new RegExp('<body class="[^"]*\\bm-' + id + '\\b').test(h) && /<h1/.test(h) && /id="services"/.test(h) && /id="contact"/.test(h) ? id : null; });
    assert.deepStrictEqual(vus, M.IDS, 'les huit modèles se rendent');
    // f. Léa : une photo par place, cherchée sur Pexels, regardée par Claude, jamais de visage, de logo ni de hors-sujet
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    fakes.PEXELS.recherches.length = 0;
    const vision0 = fakes.VISION.appels;
    const lp = await prospect('pexels', 'Froid Caraïbes', 'climatisation', 'Ducos', { phone: '+596 696 44 33 22' });
    const fp = await DEMO.fabriquer(db, lp, {});
    const sp = fp.site.spec;
    const roles = sp.photos.map(function (p) { return p.role + (p.pour !== undefined ? p.pour : ''); });
    assert.ok(roles.indexOf('hero') >= 0 && roles.indexOf('service0') >= 0 && roles.indexOf('service1') >= 0 && roles.indexOf('apropos') >= 0 && roles.indexOf('service2') < 0 && sp.photos.every(function (p) { return p.credit && p.credit.source === 'Pexels' && p.credit.auteur && p.sha; }) && sp.provenance.photos === 'banque', 'une photo pour le haut, pour chaque service qui a sa recherche, pour la présentation : ' + roles.join(' '));
    assert.ok(fakes.VISION.appels === vision0 + 1 && fakes.VISION.vues.length >= 8 && sp.photos.every(function (p) { const f = Number(p.credit.id.slice(2)) % 10; return f !== 0 && f !== 4 && f !== 5; }) && fakes.VISION.vues.some(function (id) { return id % 10 === 0; }), 'chaque candidate regardée ; les visages, logos et hors-sujet recalés : ' + sp.photos.map(function (p) { return p.credit.id; }).join(' '));
    assert.ok(fakes.PEXELS.recherches.indexOf('modern air conditioner living room') >= 0 && fakes.PEXELS.recherches.indexOf('air conditioner installation') >= 0 && fakes.PEXELS.recherches.every(function (q) { return !IM.PERSONNES.test(q); }) && fp.site.data.photos.v === IM.VERSION && fp.site.data.photos.notes.recalees > 0, 'recherches tirées des textes, aucune personne : ' + fakes.PEXELS.recherches.join(', '));
    const ap = R.rendre(fp.site, { mode: 'apercu', contactNovalemo: 'louis@novalemo-mq.fr' });
    const ml = ap.files.find(function (f) { return /mentions-legales/.test(f.file); }).data;
    assert.ok(/photo de <a[^>]+>Photographe \d<\/a> sur <a[^>]+>Pexels<\/a>/.test(ml) && /Photos d'illustration/.test(ap.files[0].data) && /<img src="[^"]+i1\.jpg"[^>]* alt="Scène de métier n° \d+, nette et lumineuse"/.test(ap.files[0].data) && ap.hero && require('../lib/sites/rubriques').VARIANTES[ap.hero].photo !== 'non' && /<section class="r r-hero-[\s\S]*?<img src="[^"]+\.jpg"/.test(ap.files[0].data), 'crédits dans les mentions légales, bandeau honnête, la description neutre de Léa en texte alternatif, une photo en haut : ' + ap.hero);
    assert.ok(fp.site.data.revue && fp.site.data.revue.relu && sp.da.v === 3 && /Mes%20horaires/.test(ap.files[0].data) && /Nom%20officiel%20de%20mon%20entreprise/.test(ap.files[0].data), 'relu par Iris ; « Je veux ce site » demande aussi le nom officiel');
    // g. un voisin du même métier, même commune : d'autres photos, un autre site
    const lp2 = await prospect('pexels2', 'Clim Ducos Services', 'climatisation', 'Ducos', { phone: '+596 696 55 33 22' });
    const fp2 = await DEMO.fabriquer(db, lp2, {});
    const ids1 = sp.photos.map(function (p) { return p.credit.id; }), ids2 = fp2.site.spec.photos.map(function (p) { return p.credit.id; });
    assert.ok(ids2.length >= 3 && ids2.every(function (id) { return ids1.indexOf(id) < 0; }) && !(fp2.site.spec.da.palette === sp.da.palette && fp2.site.spec.da.type === sp.da.type) && (fp2.site.spec.photo_ids || []).length === ids2.length, 'voisin : autres photos, autre site');
    // h. sans clé Pexels : la petite banque pour les métiers où elle a du sens ; sinon un haut de page sans photo
    delete process.env.HQ_PEXELS_KEY;
    const lr = await prospect('table', 'Chez Ginette', 'restaurant', 'Le Diamant', { phone: '+596 696 77 88 99' });
    const fr = await DEMO.fabriquer(db, lr, {});
    assert.ok(fr.site.spec.photos.length === 2 && fr.site.spec.photos.every(function (p) { return p.credit && p.credit.source === 'Unsplash' && /unsplash\.com\/photos\//.test(p.credit.page); }) && fr.site.spec.photos[0].role === 'hero' && fr.site.spec.da.modele === 'comptoir', 'banque de secours pour un restaurant, sur le modèle Comptoir');
    const lg = await prospect('serrure', 'Serrurerie du Nord', 'serrurier', 'Le Lorrain', { phone: '+596 596 11 22 33' });
    const fg = await DEMO.fabriquer(db, lg, {});
    const rg = R.rendre(fg.site, { mode: 'apercu' });
    const heroHtml = (rg.files[0].data.match(/<section class="r r-hero-[\s\S]*?<\/section>/) || [''])[0];
    assert.ok(!fg.site.spec.photos.length && fg.site.spec.da.hero === 'nu' && rg.hero && heroHtml && !/<img\b/.test(heroHtml) && fg.site.spec.compo && fg.site.spec.compo.template && require('../lib/sites/rubriques').VARIANTES[rg.hero].photo !== 'oui', 'sans photo : un template dont l\'ouverture s\'en passe, rangé dans la fiche (' + rg.hero + ')');
    // i. Margot : la recherche d'après le nom ne suffit pas, le client confirme ; ce que la loi exige selon la forme
    assert.ok(fg.site.spec.legal && fg.site.spec.legal.siren === '552100554' && !fg.site.spec.legal.confirme && J.questions(fg.site.spec)[0].cle === 'identite', 'trouvée dans le registre d\'après le nom, à confirmer par le client');
    const manque = F.manque(fg.site.spec).map(function (x) { return x.cle; });
    assert.ok(['portable', 'legal', 'horaires', 'logo', 'photos', 'services'].every(function (k) { return manque.indexOf(k) >= 0; }) && /nom officiel de votre entreprise/i.test(F.texte(fg.site.spec)) && /un maximum de photos/i.test(F.texte(fg.site.spec)), 'fiche : ' + manque.join(', '));
    const complet = { objectif: 'devis', zone: 'Le Robert et Le François', contact: { tel: '+596696112233', horaires: ['lundi : 8 h à 17 h'] }, logo: { fichier: 'logo.png' }, legal: { raison_sociale: 'JEAN-MARC TELL', nature: '1000', siren: '552100554', adresse: 'Morne Bois, 97214 Le Lorrain', dirigeant: 'JEAN-MARC TELL', source: 'registre', confirme: true }, provenance: { services: 'client', photos: 'client', objectif: 'client', zone: 'client' } };
    assert.deepStrictEqual(F.manque(complet), [], 'rien ne manque : pas de fiche');
    assert.ok(J.exigences({ secteur: 'agence immobilière', legal: {} }).some(function (e) { return e.cle === 'ordre' && /carte professionnelle/.test(e.question); }) && J.exigences({ legal: { nature: '5710' } }).some(function (e) { return e.cle === 'capital'; }) && !J.exigences({ legal: { nature: '1000' } }).some(function (e) { return e.cle === 'capital'; }) && J.numeroValide('84321765400014') && !J.numeroValide('84321765400015'), 'profession réglementée, capital des sociétés, SIRET vérifié par sa clé');
    // j. Emma : la fiche (nom officiel compris), puis l'outil mentions_legales ; Margot vérifie dans le registre
    const ibF = await message(lg, 'Ça me plaît, combien ?');
    const rf = await exE().fiche_client({ reponse_id: ibF.id });
    assert.ok(rf.a_coller_tel_quel && /portable/.test(rf.a_coller_tel_quel) && /nom officiel/.test(rf.a_coller_tel_quel) && db.tables.hq_leads.find(function (l) { return l.id === lg.id; }).data.fiche, 'Emma reçoit la fiche à coller : ' + JSON.stringify(rf).slice(0, 160));
    db.tables.hq_inbox.filter(function (x) { return x.status === 'test-fiche'; }).forEach(function (x) { x.status = 'traite'; });
    db.tables.hq_inbox.find(function (x) { return x.id === ibF.id; }).status = 'test-fiche';
    const vues = await exE().lister_reponses({ statut: 'test-fiche', limite: 10 });
    const vue = (Array.isArray(vues) ? vues : []).find(function (x) { return x.id === ibF.id; });
    assert.ok(vue && /envoyée le/.test(vue.son_site_novalemo.fiche) && vue.son_site_novalemo.mentions_legales && vue.son_site_novalemo.mentions_legales.completes === false && /nom officiel/i.test(vue.son_site_novalemo.mentions_legales.a_demander[0]), 'Emma voit que la fiche est partie et ce qu\'il manque aux mentions légales');
    const ibJ = await message(lp, 'Notre nom officiel c\'est FROID CARAIBES, une SARL');
    const mj = await exE().mentions_legales({ reponse_id: ibJ.id, nom_officiel: 'FROID CARAIBES' });
    const lJ = leSite(fp.site.id).spec.legal;
    assert.ok(mj.trouve && lJ.siren === '843217654' && lJ.confirme && lJ.forme === 'SARL' && lJ.dirigeant === 'Paul MARTIN' && !mj.mentions_completes && mj.encore_a_demander.some(function (q) { return /capital social/.test(q); }), 'nom officiel confirmé dans le registre, le capital reste à demander : ' + JSON.stringify(mj));
    const mj2 = await exE().mentions_legales({ reponse_id: ibJ.id, capital: '5 000 euros' });
    const mlJ = R.rendre(leSite(fp.site.id), { mode: 'live', url: 'https://froid-caraibes.com/', identite: idv.identite }).files.find(function (f) { return /mentions-legales/.test(f.file); }).data;
    assert.ok(mj2.mentions_completes && /FROID CARAIBES<\/strong>, SARL au capital de 5 000 €/.test(mlJ) && /RCS Fort-de-France 843 217 654/.test(mlJ) && /Siège social : Zone de Champigny, 97224 Ducos/.test(mlJ) && /Directeur de la publication : Paul MARTIN \(gérant\)/.test(mlJ) && !/Aperçu :/.test(mlJ), 'mentions complètes d\'une SARL : ' + mlJ.slice(mlJ.indexOf('Éditeur'), mlJ.indexOf('Éditeur') + 300));
    const ibT = await message(lg, 'Mon nom officiel : JEAN-MARC TELL, SIRET 552 100 554 00013. Mon portable : 0696 22 33 44');
    const mT = await exE().modifier_site({ reponse_id: ibT.id, demande: 'Mon nom officiel : JEAN-MARC TELL, SIRET 552 100 554 00013. Mon portable : 0696 22 33 44', images: 'aucune' });
    const sT = leSite(fg.site.id).spec;
    const mlT = R.rendre(leSite(fg.site.id), { mode: 'live', url: 'https://serrurerie-du-nord.com/' }).files.find(function (f) { return /mentions-legales/.test(f.file); }).data;
    assert.ok(/site modifié/.test(mT) && /Mentions légales/.test(mT) && sT.legal.confirme && /JEAN-MARC TELL<\/strong>, entrepreneur individuel \(EI\), sous le nom commercial Serrurerie du Nord/.test(mlT) && /SIREN 552 100 554/.test(mlT) && sT.contact.tel === '+596596112233' && sT.contact.mobile === '+596696223344', 'un entrepreneur individuel confirmé par une retouche ; le portable s\'ajoute au fixe sans l\'effacer : ' + mT);
    assert.ok(J.donneParClient({}, { siret: '843 217 654 00015' }).legal.siret_refuse && !J.donneParClient({}, { siret: '843 217 654 00015' }).legal.a_verifier, 'un SIRET mal recopié est refusé, pas cherché');
    // k. Margot surveille les sites payés : mentions incomplètes trois jours après le paiement, Louis prévenu une fois
    const lPaye = await prospect('paye-jur', 'Clim Payée', 'climatisation', 'Le Robert', { phone: '+596 696 10 20 30', status: 'client' });
    await db.insert('hq_sites', { lead_id: lPaye.id, slug: 'clim-payee-1a2b', status: 'en_ligne', version: 1, domaine: 'clim-payee.com', paid_at: new Date(Date.now() - 4 * 86400000).toISOString(), live_at: new Date(Date.now() - 4 * 86400000).toISOString(), spec: { v: 3, nom: 'Clim Payée', secteur: 'climatisation', commune: 'Le Robert', contact: { tel: '+596696102030' } }, data: {} });
    dus(['juridique']);
    const cJ = await runtime.cycle({ db: db, agentId: 'juridique', secondes: 120 });
    const alertes = function () { return db.tables.hq_messages.filter(function (m) { return m.from_id === 'juridique' && /Clim Payée/.test(m.subject); }).length; };
    assert.ok(alertes() === 1 && /incomplète/.test(cJ.passages.map(function (p) { return p.resume; }).join(' ')), 'Louis prévenu d\'un site payé aux mentions incomplètes : ' + cJ.passages.map(function (p) { return p.resume; }).join(' | '));
    dus(['juridique']);
    await runtime.cycle({ db: db, agentId: 'juridique', secondes: 120 });
    assert.strictEqual(alertes(), 1, 'une seule fois');
    assert.ok(/La loi impose des mentions légales sur tout site/.test(require('../lib/jobs/livraison').emailPaiement(Object.assign({ formule: 'vitrine', montant_eur: 990 }, leSite(fg.site.id), { spec: Object.assign({}, leSite(fg.site.id).spec, { legal: {} }) }))), 'l\'email de paiement demande ce qui manque aux mentions');
    // l. ses photos à lui remplacent les illustrations (même modèle, mêmes couleurs, mêmes lettres) ; une retouche sans rapport ne change rien à la mise en page ; un envoi raté ne retire rien
    await db.insert('hq_fichiers', [21, 22].map(function (g) { const b = fakes.jpeg(1600, 1067, g); return { lead_id: lp.id, role: 'photo', mime: 'image/jpeg', largeur: 1600, hauteur: 1067, taille: b.length, contenu: b.toString('base64'), utilise: false }; }));
    const ibP = await message(lp, 'Voici nos photos de chantier pour le site');
    const daAvant = leSite(fp.site.id).spec.da;
    const envoyer0 = V.envoyerFichier;
    V.envoyerFichier = async function () { throw new Error('Vercel muet'); };
    const mR = await exE().modifier_site({ reponse_id: ibP.id, demande: 'Mettre nos photos de chantier sur le site', images: 'photos' });
    V.envoyerFichier = envoyer0;
    const spR = leSite(fp.site.id).spec;
    assert.ok(spR.photos.length === sp.photos.length && spR.photos.every(function (p) { return p.credit; }) && !/image\(s\) du client ajoutée/.test(mR) && /n'ont pas pu être ajoutée/.test(mR), 'envoi raté : les illustrations restent, la réponse ne prétend rien : ' + mR);
    db.tables.hq_fichiers.filter(function (f) { return f.lead_id === lp.id; }).forEach(function (f) { f.utilise = false; });
    const mp = await exE().modifier_site({ reponse_id: ibP.id, demande: 'Mettre nos photos de chantier sur le site', images: 'photos' });
    const spP = leSite(fp.site.id).spec;
    assert.ok(/site modifié/.test(mp) && spP.photos.length === 2 && spP.photos.every(function (p) { return !p.credit && p.fichier_id; }) && spP.provenance.photos === 'client' && spP.da.modele === daAvant.modele && spP.da.palette === daAvant.palette && spP.da.type === daAvant.type && !spP.photo_ids, 'ses photos à la place des illustrations, même modèle, mêmes couleurs, mêmes lettres : ' + mp);
    const daP = JSON.stringify(spP.da);
    const ibH = await message(lp, 'Mettez nos horaires : lundi au vendredi 7 h 30 à 17 h');
    await exE().modifier_site({ reponse_id: ibH.id, demande: 'Mettez nos horaires : lundi au vendredi 7 h 30 à 17 h', images: 'aucune' });
    assert.strictEqual(JSON.stringify(leSite(fp.site.id).spec.da), daP, 'une retouche d\'horaires ne change pas la mise en page');
    // m. Iris relit les aperçus pas encore partis (même les plus anciens), jamais le visage de ceux déjà vus
    const lI = await prospect('iris', 'Élec François', 'électricité', 'Le François');
    const lV = await prospect('iris-vu', 'Élec Vu', 'électricité', 'Le Vauclin', { status: 'contacte' });
    const specIris = function (nom, commune) { return { v: 3, nom: nom, activite: 'Électricité', metier: 'Le meilleur électricien de l\'île', secteur: 'électricité', commune: commune, accroche: 'Votre partenaire électricité de confiance !', services: services3, contact: { tel: '+596696998877' } }; };
    const sI = (await db.insert('hq_sites', { lead_id: lI.id, slug: 'iris-1a2b', status: 'brouillon', version: 1, spec: specIris('Élec François', 'Le François') }))[0];
    const sV = (await db.insert('hq_sites', { lead_id: lV.id, slug: 'iris-vu-1a2b', status: 'apercu', version: 1, spec: specIris('Élec Vu', 'Le Vauclin'), url_apercu: 'https://x/a/iris-vu-1a2b/', published_at: new Date().toISOString() }))[0];
    db.tables.hq_sites.filter(function (x) { return ['brouillon', 'apercu'].indexOf(x.status) >= 0 && x.id !== sI.id && x.id !== sV.id; }).forEach(function (x) { x.data = Object.assign({}, x.data || {}, { revue: { v: DN.VERSION, relu: true } }); });
    dus(['da']);
    const cI = await runtime.cycle({ db: db, agentId: 'da', secondes: 120 });
    const sI2 = leSite(sI.id), sV2 = leSite(sV.id);
    assert.ok(sI2.spec.metier === 'Électricité' && sI2.spec.accroche === 'Fuites, chauffe-eau et salle de bain.' && sI2.spec.da && sI2.spec.da.v === 3 && sI2.data.revue.relu && sI2.version === 2, 'Iris corrige un aperçu pas encore parti : ' + JSON.stringify(cI.passages.map(function (p) { return p.resume; })));
    const RV = require('../lib/sites/rendu');
    assert.ok(sV2.spec.accroche === 'Votre partenaire électricité de confiance !' && !sV2.spec.da && sV2.data.revue.relu && sV2.data.revue.restants.length && sV2.spec.compo && RV.rendre(sV2, { mode: 'apercu' }).files[0].data === RV.rendre(Object.assign({}, sV2, { spec: Object.assign({}, sV2.spec, { compo: undefined }) }), { mode: 'apercu' }).files[0].data, 'un aperçu déjà vu ne change pas de visage (sa composition est seulement rangée, telle qu\'il l\'affiche déjà)');
    // n. Léa reprend un aperçu fabriqué avant que la clé Pexels n'arrive
    const lL = await prospect('lea', 'Clim Sans Photo', 'climatisation', 'Sainte-Luce', { phone: '+596 696 31 32 33' });
    const sL = (await db.insert('hq_sites', { lead_id: lL.id, slug: 'clim-sans-photo-1a2b', status: 'brouillon', version: 1, spec: Object.assign({}, base, { nom: 'Clim Sans Photo', secteur: 'climatisation', commune: 'Sainte-Luce', photo_hero: 'modern air conditioner living room', photos: [], contact: { tel: '+596696313233' }, da: { v: 3, modele: 'atelier', palette: 'marine-jaune', type: 'barlow', hero: 'nu', services: 'icones', essai: 0 } }), data: {} }))[0];
    db.tables.hq_sites.filter(function (x) { return ['brouillon', 'apercu'].indexOf(x.status) >= 0 && x.id !== sL.id; }).forEach(function (x) { x.data = Object.assign({}, x.data || {}, { photos: { v: IM.VERSION } }); });
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    dus(['photos']);
    const cL = await runtime.cycle({ db: db, agentId: 'photos', secondes: 120 });
    const sL2 = leSite(sL.id);
    assert.ok(sL2.spec.photos.length >= 2 && sL2.spec.photos.every(function (p) { return p.credit && p.role; }) && sL2.spec.da.hero !== 'nu' && sL2.spec.da.palette === 'marine-jaune' && sL2.spec.da.type === 'barlow' && sL2.data.photos.v === IM.VERSION && sL2.version === 2, 'Léa illustre l\'aperçu, le haut de page montre la photo, mêmes couleurs et mêmes lettres : ' + cL.passages.map(function (p) { return p.resume; }).join(' | '));
    // n2. un prospect sans email (à appeler) n'a encore rien vu : Léa reprend aussi son aperçu ; un prospect écarté, jamais
    const unePhoto = [{ fichier: 'ancienne.jpg', credit: { id: 'px-ancienne' }, role: 'hero' }];
    const lA = await prospect('lea-tel', 'Clim Au Téléphone', 'climatisation', 'Le Robert', { phone: '+596 696 41 42 43', email: null, status: 'a_appeler' });
    const sA = (await db.insert('hq_sites', { lead_id: lA.id, slug: 'clim-tel-1a2b', status: 'apercu', version: 1, url_apercu: 'https://x/a/clim-tel-1a2b/', spec: Object.assign({}, base, { nom: 'Clim Au Téléphone', secteur: 'climatisation', commune: 'Le Robert', photo_hero: 'air conditioner technician', photos: unePhoto, contact: { tel: '+596696414243' } }), data: {} }))[0];
    const lE = await prospect('lea-ecarte', 'Clim Écartée', 'climatisation', 'Le Robert', { status: 'ecarte' });
    const sE = (await db.insert('hq_sites', { lead_id: lE.id, slug: 'clim-ecartee-1a2b', status: 'apercu', version: 1, url_apercu: 'https://x/a/clim-ecartee-1a2b/', spec: Object.assign({}, base, { nom: 'Clim Écartée', secteur: 'climatisation', commune: 'Le Robert', photo_hero: 'air conditioner', photos: [], contact: { tel: '+596696414244' } }), data: {} }))[0];
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    dus(['photos']);
    const cA = await runtime.cycle({ db: db, agentId: 'photos', secondes: 120 });
    const sA2 = leSite(sA.id), sE2 = leSite(sE.id);
    assert.ok(sA2.version === 2 && !sA2.data.photos.rien && sA2.spec.photos.length >= 2 && sA2.spec.photos.every(function (p) { return p.fichier !== 'ancienne.jpg'; }), 'à appeler : pas encore vu, Léa le réillustre : ' + cA.passages.map(function (p) { return p.resume; }).join(' | '));
    assert.ok(sE2.version === 1 && sE2.data.photos.rien === 'prospect injoignable' && !sE2.spec.photos.length, 'écarté : rien dépensé pour son site');
    delete process.env.HQ_PEXELS_KEY;
    // o. une fiche qui ne se rend pas ne bloque plus la publication des autres sites
    const casse = (await db.insert('hq_sites', { lead_id: lL.id, slug: 'casse-1a2b', status: 'apercu', version: 1, spec: { nom: 'Fiche cassée' }, data: {} }))[0];
    const rendre0 = R.rendre;
    R.rendre = function (site, o) { if (site.slug === 'casse-1a2b') throw new Error('fiche illisible'); return rendre0(site, o); };
    const pubC = await P.publier(db, { raison: 'test fiche cassée' });
    R.rendre = rendre0;
    assert.ok(pubC.publie && db.tables.hq_messages.some(function (m) { return /impossible\(s\) à rendre/.test(m.subject) && /Fiche cassée/.test(m.body); }), 'publication faite sans la fiche cassée, Louis prévenu : ' + pubC.resume);
    casse.status = 'annule';
    // p. Missions : la clé Pexels est essayée avant d'être enregistrée
    const MI = require('../lib/missions');
    assert.ok(/clé Pexels refusée/.test((await MI.enregistrer({ HQ_PEXELS_KEY: 'mauvaise' })).erreur || ''), 'clé Pexels refusée avec la raison');
    const okP = await MI.enregistrer({ HQ_PEXELS_KEY: 'bonne-cle-pexels' });
    assert.ok(okP.ok && okP.enregistre.indexOf('HQ_PEXELS_KEY') >= 0, 'clé Pexels essayée puis enregistrée : ' + JSON.stringify(okP));
    delete process.env.HQ_PEXELS_KEY;
    console.log('Moteur des sites OK : huit modèles de métier, voisins toujours différents, contrastes, titre clair et phrase concrète, WhatsApp d\'abord et fixe gardé, Léa et ses photos regardées une à une (visages, logos et hors-sujet recalés), banque de secours, Margot et le registre (SARL, EI, capital, alerte), fiche du client, ses photos à la place, retouches sans effet de bord, Iris, publication robuste, clé Pexels');
  }
  // 29 bis. LA RELECTURE DU MOTEUR v3 : chaque défaut trouvé est rejoué ici
  {
    const IM = require('../lib/sites/images'), J = require('../lib/sites/juridique'), R = require('../lib/sites/rendu'), DN = require('../lib/sites/donne'), A = require('../lib/sites/atelier'), DEMO = require('../lib/jobs/demo');
    const sv = [{ titre: 'Installation', texte: 'Split, gainable ou cassette : l\'appareil posé proprement.', icone: 'flocon', photo: 'air conditioner installation' }, { titre: 'Entretien', texte: 'Filtres et évacuation nettoyés, moins de pannes.', icone: 'cle', photo: 'air conditioner filter cleaning' }, { titre: 'Dépannage', texte: 'On cherche la cause avant de réparer.', icone: 'outils', photo: 'air conditioner repair tools' }];
    const clim = { v: 3, nom: 'Clim Relue', activite: 'Climatisation', metier: 'Climatisation', secteur: 'climatisation', commune: 'Ducos', objectif: 'devis', accroche: 'Pose, entretien et dépannage de climatiseurs pour les maisons.', photo_hero: 'modern air conditioner living room', services: sv, contact: { tel: '+596696123499', email: 'clim@relue.fr' } };
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    // 1. un quota Pexels au milieu des recherches : pas de plantage, rien de posé à moitié, nouvel essai dans l'heure
    fakes.PEXELS.recherches.length = 0; fakes.PEXELS.quotaApres = 1;
    const rq = await IM.choisir(clim, {});
    fakes.PEXELS.quotaApres = null;
    assert.ok(!rq.photos.length && /quota/.test(rq.erreur) && rq.reessai === 65, 'quota en cours de route : ' + JSON.stringify({ erreur: rq.erreur, reessai: rq.reessai }));
    // 4. sans le regard de Claude (budget du jour, panne), aucune photo de banque d'images n'est posée
    const rb = await IM.choisir(clim, { peutDepenser: function () { return false; } });
    fakes.VISION.panne = true;
    const rp = await IM.choisir(clim, {});
    fakes.VISION.panne = false;
    assert.ok(!rb.photos.length && rb.reessai === 720 && !rp.photos.length && rp.reessai === 120 && /regard indisponible/.test(rp.erreur), 'sans regard, aucune photo : ' + [rb.erreur, rp.erreur].join(' | '));
    // 5. un aperçu fabriqué sans clé (ou pendant un quota) est repris par Léa dès que possible
    delete process.env.HQ_PEXELS_KEY;
    const lk = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:sans-cle', source: 'maps', name: 'Froid du Sud', sector: 'climatisation', island: 'MQ', commune: 'Le Marin', email: 'sanscle@test-mq.fr', email_source: 'site', phone: '+596 696 12 98 76', score: 80, status: 'a_contacter' }))[0];
    const fk = await DEMO.fabriquer(db, lk, {});
    assert.ok(fk.site.data.photos.reessai && Date.parse(fk.site.data.photos.reessai) <= Date.now() + 1000 && /pas de clé/.test(fk.site.data.photos.erreur), 'sans clé : Léa reprendra l\'aperçu dès que la clé est branchée : ' + JSON.stringify(fk.site.data.photos));
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    // 7. la photo d'un service suit son titre : un service retiré ou déplacé ne prend pas la photo d'un autre
    const ph = [{ fichier: 'i1.jpg', credit: { id: 'px1' }, role: 'service', pour: 0, pour_titre: 'installation' }, { fichier: 'i2.jpg', credit: { id: 'px2' }, role: 'service', pour: 1, pour_titre: 'entretien' }, { fichier: 'i3.jpg', credit: { id: 'px3' }, role: 'service', pour: 2, pour_titre: 'depannage' }];
    const al = R.repartir({ services: [sv[1], sv[2], { titre: 'Contrat annuel', texte: 'Deux visites par an.' }], photos: ph });
    assert.ok(al.services[0].fichier === 'i2.jpg' && al.services[1].fichier === 'i3.jpg' && !al.services[2], 'photos rangées par titre après une retouche : ' + JSON.stringify(Object.keys(al.services).map(function (k) { return k + '=' + al.services[k].fichier; })));
    // 8, 9, 21. le grand titre jamais minuscule ; liens du menu valables sur les mentions ; une page par service même pour deux titres proches ; étoiles exactes ; icônes justes
    const sp8 = Object.assign({}, clim, { services: [sv[0], Object.assign({}, sv[0], { titre: 'Installation.' }), sv[2]], google: { note: 4.5, avis: 12 } });
    sp8.da = DN.donner(sp8, {});
    const r8 = R.rendre({ slug: 'releve-1a2b', spec: sp8, formule: 'signature' }, { mode: 'live', url: 'https://releve.com/' });
    const r8a = R.rendre({ slug: 'releve-1a2b', spec: sp8 }, { mode: 'apercu' });
    const pagesServ = r8.files.map(function (f) { return f.file; }).filter(function (f) { return /services\/.+\/index/.test(f); });
    assert.ok(/\.h1\{font-size:max\(1\.75rem,/.test(r8.files[0].data) && /href="\/a\/releve-1a2b\/#services"/.test(r8a.files.find(function (f) { return /mentions-legales/.test(f.file); }).data) && new Set(pagesServ).size === pagesServ.length && pagesServ.some(function (f) { return /installation-2\//.test(f); }) && /--n:90%/.test(r8a.files[0].data), 'titre lisible, liens vers l\'accueil, pages de service distinctes, 4,5 étoiles : ' + pagesServ.join(' '));
    assert.ok(R.iconePour('Prêt-à-porter', 'x') === 'x' && R.iconePour('Commerce', 'x') === 'x' && R.iconePour('Mercerie', 'x') === 'x' && R.iconePour('Entreprise', 'x') === 'x' && R.iconePour('Bureau', 'x') === 'x' && R.iconePour('Pêche en mer', 'x') === 'bateau' && R.iconePour('Gros œuvre', 'x') === 'maison', 'icônes : un mot pris au début d\'un mot seulement');
    assert.strictEqual(require('../lib/chasse/nd-mots').FORMES_JURIDIQUES['6533'], 'GAEC', 'code 6533 : GAEC');
    // 10. ce que le client dit l'emporte sur ce qu'on avait trouvé seul
    const s10 = { nom: 'Serrurerie', commune: 'Le Lorrain', contact: { tel: '+596696000001', email: 'a@b.fr' }, legal: { raison_sociale: 'FROID CARAIBES', siren: '843217654', source: 'registre', verifie_le: new Date().toISOString() } };
    const c10 = await J.completer(J.donneParClient(s10, { nom_officiel: 'JEAN-MARC TELL' }), { name: 'Serrurerie du Nord' });
    assert.ok(c10.trouve && c10.spec.legal.siren === '552100554' && c10.spec.legal.confirme && !c10.spec.legal.nom_donne, 'le nom officiel donné par le client remplace l\'ancienne trouvaille : ' + c10.resume);
    // 11. le siège, jamais un établissement : une SAS de Baie-Mahault avec un établissement au Lamentin
    const c11 = await J.completer(J.donneParClient({ nom: 'Clim Nord', commune: 'Le Lamentin', contact: { tel: '+596696000002', email: 'c@d.fr' } }, { nom_officiel: 'CLIM NORD GWADA' }), {});
    const m11 = J.mentionsHtml(c11.spec, {});
    assert.ok(c11.trouve && c11.spec.legal.dep === '971' && /Siège social : Zi de Jarry, 97122 Baie-Mahault/.test(m11) && !/Fort-de-France/.test(m11) && J.questions(c11.spec).some(function (q) { return q.cle === 'rcs'; }), 'siège lu dans le registre, greffe demandé hors Martinique : ' + m11.slice(m11.indexOf('<p>'), m11.indexOf('<p>') + 220));
    // 15. le greffe donné par le client
    const s15 = J.donneParClient(c11.spec, { greffe: 'RCS Pointe-à-Pitre', capital: '10 000 €' });
    assert.ok(/RCS Pointe-à-Pitre 732 829 320/.test(J.mentionsHtml(s15, {})) && J.complet(s15), 'greffe donné par le client, mentions complètes');
    // 12. le téléphone et l'email sont exigés ; 13. l'hébergeur à son adresse actuelle
    const ei = { nom: 'Tell', contact: { email: 'tell@exemple.fr' }, legal: { raison_sociale: 'JEAN-MARC TELL', nature: '1000', siren: '552100554', adresse: 'Morne Bois, 97214 Le Lorrain', dirigeant: 'JEAN-MARC TELL', source: 'registre', confirme: true } };
    assert.ok(!J.complet(ei) && J.manquants(ei).some(function (e) { return e.cle === 'telephone'; }) && J.complet(Object.assign({}, ei, { contact: { email: 'tell@exemple.fr', tel: '+596596112244' } })) && /440 N Barranca Avenue #4133, Covina, CA 91723/.test(J.HEBERGEUR_TEXTE), 'téléphone exigé ; Vercel à Covina');
    // 16. une recherche refusée par l'annuaire ne bloque pas les autres sites
    const lA = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:jur-a', source: 'maps', name: 'AB', sector: 'nettoyage', island: 'MQ', commune: 'Ducos', status: 'client' }))[0];
    const lB = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:jur-b', source: 'maps', name: 'Froid Caraïbes Bis', sector: 'climatisation', island: 'MQ', commune: 'Ducos', status: 'client' }))[0];
    const sA = (await db.insert('hq_sites', { lead_id: lA.id, slug: 'jur-a-1a2b', status: 'commande', version: 1, spec: { v: 3, nom: 'AB', contact: { tel: '+596696000003' }, legal: { a_verifier: true, nom_donne: 'AB' } }, data: {} }))[0];
    const sB = (await db.insert('hq_sites', { lead_id: lB.id, slug: 'jur-b-1a2b', status: 'commande', version: 1, spec: { v: 3, nom: 'Froid Caraïbes Bis', contact: { tel: '+596696000004' }, legal: { a_verifier: true, nom_donne: 'FROID CARAIBES' } }, data: {} }))[0];
    dus(['juridique']);
    await runtime.cycle({ db: db, agentId: 'juridique', secondes: 120 });
    assert.ok(leSite(sB.id).spec.legal.siren === '843217654' && leSite(sB.id).spec.legal.confirme && leSite(sA.id).spec.legal.introuvable && !leSite(sA.id).spec.legal.a_verifier, 'la recherche refusée est notée, les autres sites passent');
    sA.status = 'annule'; sB.status = 'annule';
    // 17. un fixe donné quand on n'avait que son portable : le portable reste pour WhatsApp
    const s17 = A.appliquerFaitsClient({ contact: { tel: '+596696112233' } }, { telephone: '0596 70 00 00' }, {});
    assert.ok(s17.contact.tel === '+596596700000' && s17.contact.mobile === '+596696112233', 'fixe ajouté, portable gardé : ' + JSON.stringify(s17.contact));
    delete process.env.HQ_PEXELS_KEY;
    console.log('Relecture v3 OK : quota sans plantage, aucune photo sans regard, reprise de Léa, photos rangées par titre, titres lisibles, liens des mentions, pages de service distinctes, étoiles et icônes justes, correction du client prioritaire, siège et greffe, téléphone exigé, Vercel à Covina, annuaire qui refuse une recherche, fixe et portable');
  }
  // 30. LA PORTE DE LA TOUR : mot de passe créé avec un jeton Vercel (du projet fixé), connexion, essais comptés avant
  // d'être vérifiés (même lancés en même temps), verrou par adresse et par bloc IPv6, appareil connu jamais bloqué par les
  // autres, cookie signé, version du mot de passe en base (une tour restée sur l'ancien n'ouvre plus rien), génération des
  // sessions, déconnexion fermée côté serveur, cron fermé sans son secret
  {
    const A = require('../lib/acces');
    const H = require('../api/acces.js');
    const HQ = require('../api/hq.js');
    const T = require('../api/tick.js');
    db.tables.hq_config = db.tables.hq_config.filter(function (c) { return !/^(acces|essai:|fermee:)/.test(c.key); });
    A.forcerBase(db); A.rythme(0);
    const hote = 'btprecruit-crm.vercel.app', origine = 'https://btprecruit-crm.vercel.app';
    const MDP = 'La tour de Louis, 2026 !';
    let jar = {};
    const appel = async function (handler, methode, corps, opts) {
      opts = opts || {};
      const headers = { host: hote, 'user-agent': opts.ua || 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1', 'x-real-ip': opts.ip || '203.0.113.7' };
      if (methode === 'POST' && !opts.sansOrigine) { headers.origin = origine; headers['content-type'] = 'application/json'; }
      Object.assign(headers, opts.headers || {});
      const pot = opts.jar || jar;
      const ck = Object.keys(pot).filter(function (k) { return pot[k]; }).map(function (k) { return k + '=' + pot[k]; }).join('; ');
      if (ck && !opts.sansCookie) headers.cookie = ck;
      let out = null; const ent = {};
      const res = { statusCode: 0, setHeader: function (k, v) { ent[k.toLowerCase()] = v; }, getHeader: function (k) { return ent[k.toLowerCase()]; }, end: function (x) { out = { code: this.statusCode, corps: x ? JSON.parse(x) : null }; } };
      await handler({ method: methode, headers: headers, body: corps || null, url: '/api/x', query: opts.query }, res);
      const lignes = [].concat(ent['set-cookie'] || []);
      if (!opts.sansCookie || opts.garder) lignes.forEach(function (l) { const m = l.match(/^([^=]+)=([^;]*)/); if (m) pot[m[1]] = /Max-Age=0(;|$)/.test(l) ? '' : m[2]; });
      out.cookies = lignes;
      return out;
    };
    const redemarrerAvec = function () { process.env.HQ_ACCES = fakes.VERCEL.valeurs.HQ_ACCES; process.env.HQ_SESSION = fakes.VERCEL.valeurs.HQ_SESSION; };
    delete process.env.HQ_ACCES; delete process.env.HQ_SESSION; delete process.env.CRON_SECRET; delete process.env.HQ_VERCEL_TOKEN;
    // A. avant le mot de passe : tout est fermé, seule la porte répond (et ne dit rien de la base)
    const e0 = await appel(H, 'GET', null, { query: { op: 'etat' } });
    const w0 = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    const t0b = await appel(T, 'POST', {});
    assert.ok(e0.corps.configure === false && e0.corps.connecte === false && e0.corps.base === undefined && e0.corps.version === null && w0.code === 401 && w0.corps.configurer && t0b.code === 401, 'sans mot de passe : la tour est fermée, seule la porte répond');
    // B. création : trop court, évident, jeton illisible, jeton qui ne voit qu'un projet du même nom ailleurs ; puis le bon
    const tropCourt = await appel(H, 'POST', { op: 'creer', jeton: 'vercel_jeton_valide_1234567890', mdp: 'abc' });
    const evident = await appel(H, 'POST', { op: 'creer', jeton: 'vercel_jeton_valide_1234567890', mdp: 'Motdepasse2026' });
    const jetonFaux = await appel(H, 'POST', { op: 'creer', jeton: 'pas un jeton !', mdp: MDP }, { ip: '203.0.113.8' });
    assert.ok(tropCourt.code === 400 && /12 caractères/.test(tropCourt.corps.erreur) && evident.code === 400 && /deviner/.test(evident.corps.erreur) && jetonFaux.code === 400 && /jeton Vercel/.test(jetonFaux.corps.erreur), 'mot de passe trop court ou évident, jeton illisible : refusés');
    assert.ok(A.regle('Lexonos9876#') === null && A.regle('Azerty123456!') !== null, 'le nom d\'une entreprise de Louis suivi de chiffres est permis ; un mot que tout le monde essaie ne l\'est pas');
    const ecr0 = fakes.VERCEL.ecrituresEnv || 0;
    fakes.VERCEL.appelsPirate = [];
    const pirate = await appel(H, 'POST', { op: 'creer', jeton: 'vercel_jeton_pirate_0123456789', mdp: 'Le mot de passe du pirate 99' }, { ip: '203.0.113.66' });
    assert.ok(pirate.code === 400 && /ne voit pas le projet/.test(pirate.corps.erreur) && (fakes.VERCEL.ecrituresEnv || 0) === ecr0 && fakes.VERCEL.appelsPirate.length === 1 && /\/v9\/projects\/prj_tour\?teamId=team_test$/.test(fakes.VERCEL.appelsPirate[0]), 'un jeton qui ne voit qu\'un projet du même nom ailleurs : refusé, seul le projet fixé est demandé, rien n\'est écrit : ' + JSON.stringify([pirate.corps, fakes.VERCEL.appelsPirate]));
    assert.ok(await require('../lib/missions').ecrireVariables('vercel_jeton_valide_1234567890', { equipe: 'team_pirate', projet: { id: 'prj_pirate', nom: 'btprecruit-crm' } }, { HQ_ACCES: 'x' }).then(function () { return false; }, function (e) { return /inattendu/.test(e.message); }) && (fakes.VERCEL.ecrituresEnv || 0) === ecr0, 'jamais une variable écrite dans un autre projet que celui de la tour');
    const red = fakes.VERCEL.redemarrages.length;
    const cree = await appel(H, 'POST', { op: 'creer', jeton: 'vercel_jeton_valide_1234567890', mdp: MDP }, { ip: '203.0.113.99' });
    const env = fakes.VERCEL.env;
    assert.ok(cree.code === 200 && cree.corps.ok && (fakes.VERCEL.ecrituresEnv || 0) === ecr0 + 1 && env.HQ_ACCES && env.HQ_SESSION && env.CRON_SECRET && env.HQ_VERCEL_TOKEN && env.HQ_ACCES.type === 'sensitive' && env.HQ_SESSION.longueur >= 40 && env.CRON_SECRET.longueur >= 40 && fakes.VERCEL.redemarrages.length === red + 1, 'mot de passe créé : empreinte, clé de session, secret du cron et jeton écrits ensemble dans Vercel (sensibles), puis redémarrage : ' + JSON.stringify(cree.corps));
    assert.ok(cree.corps.version === A.versionDe(fakes.VERCEL.valeurs.HQ_ACCES) && db.tables.hq_config.find(function (c) { return c.key === 'acces'; }).value.version === cree.corps.version, 'la version du nouveau mot de passe est notée en base et rendue à la page (qui attend la tour qui la connaît)');
    assert.ok(!JSON.stringify(db.tables.hq_messages).includes(MDP) && !JSON.stringify(db.tables.hq_config).includes(MDP) && db.tables.hq_messages.some(function (m) { return m.subject === 'La tour a son mot de passe'; }), 'le mot de passe n\'est écrit nulle part en clair ; Louis prévenu');
    const h1 = await A.hacher(MDP), h2 = await A.hacher(MDP);
    assert.ok(h1 !== h2 && /^scrypt\$32768\$8\$1\$/.test(h1) && await A.bonMotDePasse(MDP, h1) && !(await A.bonMotDePasse(MDP + ' ', h1)), 'empreinte scrypt salée, vérifiée au caractère près');
    // C. la tour redémarrée connaît l'empreinte, sa clé de session et le secret du cron
    redemarrerAvec(); process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    const e1 = await appel(H, 'GET', null, { query: { op: 'etat' } });
    assert.ok(e1.corps.configure && !e1.corps.connecte && e1.corps.version === cree.corps.version && !e1.corps.redemarre, 'après le redémarrage : la porte demande le mot de passe, la version attendue est là');
    // D. mauvais mot de passe ; cinq essais ratés : même le bon attend ; une autre adresse reste libre
    const faux = await appel(H, 'POST', { op: 'connexion', mdp: 'pas le bon mot de passe' });
    assert.ok(faux.code === 401 && faux.corps.restants === 4 && !jar[A.COOKIE], 'mauvais mot de passe : refusé, aucun cookie');
    let cinquieme = null;
    for (let k = 0; k < 4; k++) cinquieme = await appel(H, 'POST', { op: 'connexion', mdp: 'toujours faux ' + k });
    const bloque = await appel(H, 'POST', { op: 'connexion', mdp: MDP });
    assert.ok(cinquieme.code === 429 && bloque.code === 429 && /Réessaie dans 15 minutes/.test(bloque.corps.erreur) && !jar[A.COOKIE], 'cinq essais ratés : l\'adresse attend 15 minutes : ' + JSON.stringify([cinquieme.corps, bloque.corps]));
    assert.ok(db.tables.hq_config.some(function (c) { return /^essai:ip:[0-9a-f]{16}$/.test(c.key) && !JSON.stringify(c).includes('203.0.113.7'); }), 'essais gardés en base, adresses jamais en clair');
    const ok1 = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '198.51.100.20' });
    assert.ok(ok1.code === 200 && jar[A.COOKIE] && jar[A.COOKIE_APP] && ok1.cookies.some(function (c) { return /^__Host-tour=/.test(c) && /HttpOnly/.test(c) && /Secure/.test(c) && /SameSite=Lax/.test(c) && /Path=\//.test(c); }), 'bon mot de passe depuis une autre adresse : session posée (HttpOnly, Secure, SameSite)');
    // E. connecté : la tour s'ouvre ; un cookie trafiqué ou expiré est refusé
    const w1 = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    assert.ok(w1.code === 200 && w1.corps.agents && w1.corps.agents.length, 'connecté : la tour répond');
    const vrai = jar[A.COOKIE];
    const pc = vrai.split('.');
    const ch = JSON.parse(Buffer.from(pc[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
    assert.ok(typeof ch.s === 'string' && ch.s.length >= 12 && ch.g === 1, 'la session porte son identifiant et la génération en cours');
    const trafique = Object.assign({}, ch, { exp: ch.exp + 365 * 86400000 });
    jar[A.COOKIE] = pc[0] + '.' + Buffer.from(JSON.stringify(trafique)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_') + '.' + pc[2];
    const w2 = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    jar[A.COOKIE] = A.signer({ app: 'x', d: Date.now() - 40 * 86400000, s: 'sess-expiree', g: 1, iat: Date.now() - 40 * 86400000, exp: Date.now() - 1000, n: 'y' });
    const w3 = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    jar[A.COOKIE] = A.signer({ app: 'x', d: Date.now() - 91 * 86400000, s: 'sess-vieille', g: 1, iat: Date.now() - 3600000, exp: Date.now() + 86400000, n: 'z' });
    const w4 = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    jar[A.COOKIE] = vrai;
    assert.ok(w2.code === 401 && w3.code === 401 && w4.code === 401, 'cookie trafiqué, expiré, ou connexion de plus de 90 jours : refusé');
    // F. un POST d'un autre site, sans origine, en formulaire ou sans type : refusé même connecté
    const sansO = await appel(HQ, 'POST', { op: 'budget', jour_usd: 9 }, { sansOrigine: true });
    const pirateO = await appel(HQ, 'POST', { op: 'budget', jour_usd: 9 }, { headers: { origin: 'https://pirate.example' } });
    const formulaire = await appel(H, 'POST', { op: 'partout' }, { headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    const sansType = await appel(H, 'POST', { op: 'partout' }, { headers: { 'content-type': '' } });
    const deguise = await appel(H, 'POST', { op: 'partout' }, { headers: { 'content-type': 'text/plain; x=application/json' } });
    assert.ok(sansO.code === 403 && pirateO.code === 403 && formulaire.code === 403 && sansType.code === 403 && deguise.code === 403, 'POST d\'un autre site, sans origine, en formulaire, sans type ou déguisé : refusé');
    // G. le cron : rien sans son secret, même hors de Vercel (sauf en local déclaré)
    process.env.VERCEL = '1';
    const c1 = await appel(T, 'GET', null, { sansCookie: true });
    const c3 = await appel(require('../api/whatsapp.js'), 'GET', null, { sansCookie: true, headers: { authorization: 'Bearer faux' } });
    const bonCron = A.cronAutorise({ headers: { authorization: 'Bearer secret-du-cron-de-test-0123456789' } });
    delete process.env.CRON_SECRET;
    const surVercel = A.cronAutorise({ headers: {} });
    delete process.env.VERCEL; delete process.env.HQ_LOCAL;
    const sansVariable = A.cronAutorise({ headers: {} });
    process.env.HQ_LOCAL = '1';
    const enLocal = A.cronAutorise({ headers: {} });
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    assert.ok(c1.code === 401 && c3.code === 401 && bonCron && !surVercel && !sansVariable && enLocal, 'cron : seulement avec son secret ; sans secret, fermé partout sauf en local déclaré');
    // H. un nouvel appareil prévient Louis, une seule fois ; le tout premier (celui qui a créé le mot de passe) ne dit rien
    const nouv = function () { return db.tables.hq_messages.filter(function (m) { return /^Nouvelle connexion/.test(m.subject || ''); }).length; };
    assert.ok(nouv() === 0, 'premier appareil : pas d\'alerte');
    const jarIphone = Object.assign({}, jar);
    jar = {};
    const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36';
    await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '192.0.2.44', ua: PC });
    const a1 = nouv();
    await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '192.0.2.44', ua: PC });
    assert.ok(a1 === 1 && nouv() === 1 && /Windows, Chrome/.test(db.tables.hq_messages.filter(function (m) { return /^Nouvelle connexion/.test(m.subject || ''); })[0].subject), 'nouvel appareil : une alerte, une seule');
    const ap = await appel(H, 'GET', null, { query: { op: 'appareils' } });
    assert.ok(ap.code === 200 && ap.corps.appareils.length === 2 && ap.corps.appareils.filter(function (x) { return x.ici; }).length === 1 && !JSON.stringify(ap.corps).includes('192.0.2.44') && JSON.stringify(ap.corps).includes('192.0.x.x'), 'appareils connus : listés, adresses masquées');
    // I. 31 essais lancés en même temps depuis une adresse neuve (le bon au milieu) : cinq seulement sont vérifiés
    const lot = [];
    for (let k = 0; k < 31; k++) lot.push(appel(H, 'POST', { op: 'connexion', mdp: k === 20 ? MDP : 'essai en rafale ' + k }, { ip: '198.51.100.77', sansCookie: true }));
    const rafale = await Promise.all(lot);
    const verifies = rafale.filter(function (x) { return x.code === 401 || x.code === 200 || (x.code === 429 && x.corps.restants === 0); }).length;
    assert.ok(verifies <= 5 && rafale[20].code === 429 && rafale.filter(function (x) { return x.code === 200; }).length === 0, 'rafale de 31 essais simultanés : cinq vérifiés au plus, le bon mot de passe arrivé après est refusé : ' + verifies);
    // J. IPv6 : toutes les adresses d'un même bloc /64 partagent le compteur ; le bloc voisin reste libre
    const v6 = [];
    for (let k = 1; k <= 5; k++) v6.push(await appel(H, 'POST', { op: 'connexion', mdp: 'faux en ipv6 ' + k }, { ip: '2001:db8:1:2::' + k, sansCookie: true }));
    const memeBloc = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '2001:db8:1:2:ffff:ffff:ffff:9', sansCookie: true });
    const voisin = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '2001:0db8:0001:0003::1', sansCookie: true });
    assert.ok(v6[4].code === 429 && memeBloc.code === 429 && voisin.code === 200 && A.cleAdresse('2001:db8:1:2::1') === A.cleAdresse('2001:0db8:0001:0002:abcd::') && A.cleAdresse('::ffff:203.0.113.5') === '203.0.113.5', 'IPv6 : un bloc /64 compte comme une adresse');
    // K. 40 essais ratés depuis 40 adresses : les appareils inconnus attendent, ceux de Louis entrent toujours
    db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'essai:tous'; });
    for (let k = 0; k < 40; k++) await appel(H, 'POST', { op: 'connexion', mdp: 'attaque ' + k }, { ip: '203.0.114.' + (k + 1), sansCookie: true });
    const inconnu = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '198.51.100.200', sansCookie: true });
    const louis = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '198.51.100.201', ua: PC });
    assert.ok(inconnu.code === 429 && louis.code === 200 && db.tables.hq_messages.some(function (m) { return /Beaucoup d'essais ratés/.test(m.subject || ''); }), '40 essais ratés de partout : les inconnus attendent 15 minutes, l\'appareil de Louis entre, Louis prévenu : ' + JSON.stringify([inconnu.corps, louis.corps]));
    // L. déconnecter partout : l'autre appareil perd sa session, celui-ci la garde, même après renouvellement
    const parti = await appel(H, 'POST', { op: 'partout' }, { ua: PC });
    const ici = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    const jarPc = Object.assign({}, jar);
    jar = jarIphone;
    const labas = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    assert.ok(parti.code === 200 && ici.code === 200 && labas.code === 401 && !jar[A.COOKIE], 'déconnecter partout : les autres sessions tombent (et leur cookie est effacé)');
    const vieux = A.signer({ app: ch.app, d: Date.now() - 3 * 86400000, s: ch.s, g: 1, iat: Date.now() - 2 * 86400000, exp: Date.now() + 20 * 86400000, n: 'w' });
    const renouvele = await appel(HQ, 'GET', null, { query: { op: 'world' }, jar: { [A.COOKIE]: vieux } });
    assert.ok(renouvele.code === 401 && !renouvele.cookies.some(function (c) { return /^__Host-tour=v1\./.test(c); }), 'une session d\'avant « partout » n\'est jamais re-signée, même par une tour qui la renouvellerait');
    // M. se déconnecter : la session est fermée côté serveur, le même cookie copié ailleurs ne rouvre rien
    jar = jarPc;
    const copie = jar[A.COOKIE];
    const dec = await appel(H, 'POST', { op: 'deconnexion' }, { ua: PC });
    const rejoue = await appel(HQ, 'GET', null, { query: { op: 'world' }, jar: { [A.COOKIE]: copie } });
    assert.ok(dec.code === 200 && !jar[A.COOKIE] && dec.cookies.some(function (c) { return /^__Host-tour=;/.test(c) && /Max-Age=0/.test(c); }) && rejoue.code === 401, 'déconnexion : cookie effacé, et la session fermée côté serveur');
    // N. changer de mot de passe : l'ancien est exigé ; la nouvelle version est notée en base, l'ancienne tour se ferme
    await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '192.0.2.44', ua: PC });
    process.env.HQ_VERCEL_TOKEN = 'vercel_jeton_valide_1234567890';
    const mauvais = await appel(H, 'POST', { op: 'changer', actuel: 'faux faux faux faux', nouveau: 'Un autre mot de passe 2027' }, { ip: '192.0.2.44', ua: PC });
    const faible = await appel(H, 'POST', { op: 'changer', actuel: MDP, nouveau: '1234567890' }, { ip: '192.0.2.44', ua: PC });
    const bon = await appel(H, 'POST', { op: 'changer', actuel: MDP, nouveau: 'Un autre mot de passe 2027' }, { ip: '192.0.2.44', ua: PC });
    assert.ok(mauvais.code === 400 && /actuel incorrect/.test(mauvais.corps.erreur) && faible.code === 400 && bon.code === 200 && bon.corps.ok && bon.corps.version === A.versionDe(fakes.VERCEL.valeurs.HQ_ACCES), 'changement : l\'ancien mot de passe exigé, le nouveau doit tenir : ' + JSON.stringify([mauvais.corps, faible.corps, bon.corps]));
    // la tour qui tourne encore avec l'ancien mot de passe (le temps du redémarrage, ou un vieux déploiement) n'ouvre plus rien
    const encore = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    const ancienMdp = await appel(H, 'POST', { op: 'connexion', mdp: MDP }, { ip: '192.0.2.45', sansCookie: true });
    const eAncienne = await appel(H, 'GET', null, { query: { op: 'etat' }, sansCookie: true });
    assert.ok(encore.code === 401 && encore.corps.redemarre && ancienMdp.code === 503 && ancienMdp.corps.redemarre && eAncienne.corps.redemarre, 'ancienne tour : ni session ni ancien mot de passe, la page attend la nouvelle : ' + JSON.stringify([encore.corps, ancienMdp.corps]));
    redemarrerAvec();
    const apres = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    const nouveau = await appel(H, 'POST', { op: 'connexion', mdp: 'Un autre mot de passe 2027' }, { ip: '192.0.2.50', ua: PC });
    assert.ok(apres.code === 401 && !apres.corps.redemarre && nouveau.code === 200, 'nouvelle tour : les anciennes sessions tombent, le nouveau mot de passe entre');
    // O. mot de passe oublié : un nouveau jeton Vercel suffit, Louis prévenu par email aussi (s'il y a une boîte)
    const changes = function () { return db.tables.hq_messages.filter(function (m) { return m.subject === 'Mot de passe de la tour changé'; }).length; };
    const avantOubli = changes();
    const oubli = await appel(H, 'POST', { op: 'creer', jeton: 'vercel_jeton_neuf_abcdefghij', mdp: 'Mon nouveau mot de passe 2028' }, { ip: '192.0.2.60' });
    assert.ok(oubli.code === 200 && changes() === avantOubli + 1 && oubli.corps.version !== bon.corps.version, 'mot de passe oublié : un jeton Vercel de son compte suffit, Louis prévenu');
    // Q. base d'avant les fonctions de la porte (pas encore mise à jour) : on compte en mémoire, rien ne casse
    const rpc0 = db.rpc;
    db.rpc = async function (fn, a) { if (/^hq_(compter|acces_)/.test(fn)) throw new Error('rpc/' + fn + ' : Could not find the function public.' + fn + ' in the schema cache'); return rpc0.call(db, fn, a); };
    A.forcerBase(db); redemarrerAvec();
    db.tables.hq_config = db.tables.hq_config.filter(function (c) { return c.key !== 'acces'; });
    const sansFn = await appel(H, 'POST', { op: 'connexion', mdp: 'Mon nouveau mot de passe 2028' }, { ip: '192.0.2.61', sansCookie: true, garder: true });
    const sansFnFaux = []; for (let k = 0; k < 6; k++) sansFnFaux.push(await appel(H, 'POST', { op: 'connexion', mdp: 'raté ' + k }, { ip: '192.0.2.62', sansCookie: true }));
    const sansFnPartout = await appel(H, 'POST', { op: 'partout' });
    db.rpc = rpc0;
    const accesSansFn = db.tables.hq_config.find(function (c) { return c.key === 'acces'; });
    assert.ok(sansFn.code === 200 && sansFnFaux[4].code === 429 && sansFnFaux[5].code === 429 && sansFnPartout.code === 200 && accesSansFn && accesSansFn.value.version === A.versionDe(process.env.HQ_ACCES) && accesSansFn.value.gen >= 1, 'base sans les fonctions de la porte : connexion, verrou (en mémoire), version notée et déconnexion partout marchent quand même : ' + JSON.stringify([sansFn.corps, sansFnFaux[4].corps, sansFnPartout.corps, accesSansFn && accesSansFn.value]));
    // P. la base branchée mais muette : la porte ferme plutôt que de deviner
    const one = db.select;
    db.select = async function () { throw new Error('panne simulée'); };
    A.forcerBase(db);
    redemarrerAvec();
    const muette = await appel(HQ, 'GET', null, { query: { op: 'world' } });
    db.select = one;
    assert.ok(muette.code === 503, 'base muette : rien ne s\'ouvre');
    A.rythme(null); A.forcerBase(null);
    delete process.env.HQ_ACCES; delete process.env.HQ_SESSION; delete process.env.CRON_SECRET; delete process.env.HQ_VERCEL_TOKEN;
    console.log('Porte OK : mot de passe créé avec un jeton du projet fixé, empreinte salée, essais comptés avant vérification (rafale, IPv6 /64), appareil connu jamais bloqué, cookie signé, origine et JSON exigés, cron fermé, nouvel appareil signalé, ancienne tour fermée, déconnexion côté serveur, changement et oubli');
  }
  // 31. LE PÔLE ÉCRITURE : la charte donnée à ceux qui écrivent, les variantes en test (réparties, notées avec l'email,
  // jugées après 25 envois, la moins bonne remplacée par Colette), les formules qui sonnent robot refusées, la même
  // première phrase refusée, Emma qui se présente comme IA, l'envoi qui monte avec la santé de la boîte, la réponse qui
  // attend son heure, les anciens plafonds par défaut relevés
  {
    const E = require('../lib/ecriture'), CTX = require('../lib/context'), BX = require('../lib/jobs/boite'), ENV = require('../lib/jobs/envoi');
    // A. la charte et les deux premières variantes, réparties et stables
    const ec0 = await E.lire(db);
    assert.ok(ec0.charte.length > 300 && E.actives(ec0).map(function (v) { return v.id; }).join() === 'A,B', 'charte et variantes A et B par défaut');
    const rep0 = {};
    for (let id = 1; id <= 40; id++) { const v = E.variantePour({ id: id }, ec0); rep0[v.id] = (rep0[v.id] || 0) + 1; assert.strictEqual(E.variantePour({ id: id }, ec0).id, v.id, 'même prospect, même variante'); }
    assert.ok(rep0.A >= 12 && rep0.B >= 12, 'variantes réparties : ' + JSON.stringify(rep0));
    assert.ok(E.idDeAngle('v:A facebook') === 'A' && E.idDeAngle('v:AB') === 'AB' && !E.idDeAngle('apercu') && E.angleDe('B', 'v:A refonte') === 'v:B refonte', 'variante notée dans l\'angle de l\'email');
    // B. ceux qui écrivent avec l'IA reçoivent la charte (Emma) ; les autres, rien. Chloé n'écrit plus avec l'IA depuis le
    // 12 nov. 2026 (le message de Louis, lib/accroche.js, noté « v:L » pour les résultats) : elle n'a plus de contexte
    env = await runtime.charger(db);
    const ag = function (id) { return env.agents.find(function (a) { return a.id === id; }); };
    const cEmma = await CTX.construire(db, ag('reponses'), env.agents, env.companies, null);
    const cTheo = await CTX.construire(db, ag('analyste'), env.agents, env.companies, null);
    assert.ok(ag('redacteur').kind === 'job' && ag('redacteur').job === 'ecrire' && ag('relanceur').kind === 'job' && ag('relanceur').job === 'relancer' && /CHARTE D'ÉCRITURE/.test(cEmma.system) && !/LES MESSAGES EN TEST/.test(cEmma.user) && !/CHARTE D'ÉCRITURE/.test(cTheo.system) && E.idDeAngle('v:L sans_site') === 'L', 'la charte pour ceux qui écrivent avec l\'IA ; Chloé et Yanis en automatique, leurs emails comptés sous la variante L');
    assert.ok(ag('plume') && ag('plume').parent_id === 'emailing' && /assistante IA de Louis/.test(ag('reponses').charter), 'Colette au pôle écriture, Emma se présente comme l\'assistante IA de Louis');
    // C. la variante suit le prospect jusqu'à l'email
    const exR = tools.executeurs({ db: db, agent: ag('redacteur'), agents: env.agents, budget: env.budget, compteurs: C0(), lirePage: async function () { return {}; } });
    const lienDe = function (slug) { return new URL(db.tables.hq_sites.find(function (x) { return x.url_apercu; }).url_apercu).origin + '/' + slug; };
    const corpsTest = function (ouv, lien) { return 'Bonjour,\n\n' + ouv + '\n\nJ\'ai préparé un aperçu de ce que pourrait être votre site : ' + lien + '\n\nTout est inclus : la création, la mise en ligne sur votre nom de domaine et l\'hébergement la première année. Le site vous appartient et tout reste modifiable.\n\nJe le mets en ligne pour vous ?\n\nLouis\nNovalemo, sites internet en Martinique'; };
    const prospectTest = async function (slug, nomP) { return (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:' + slug, source: 'maps', name: nomP, sector: 'Climatisation', island: 'MQ', commune: 'Ducos', email: 'contact@' + slug + '.fr', status: 'a_contacter', score: 99, apercu_etat: 'publie', apercu_url: lienDe(slug) }))[0]; };
    const vl = await prospectTest('variante-clim', 'Variante Clim');
    const vAttendue = E.variantePour(vl, ec0);
    const listeV = await exR.lister_leads({ statut: 'a_contacter', limite: 20 });
    const ligneV = listeV.find(function (x) { return x.id === vl.id; });
    assert.ok(ligneV && String(ligneV.variante).indexOf(vAttendue.id + ' ') === 0, 'lister_leads donne sa variante : ' + JSON.stringify(ligneV && ligneV.variante));
    const okV = await exR.rediger_emails({ emails: [{ lead_id: vl.id, objet: 'Le site de Variante Clim', angle: 'facebook', corps: corpsTest('Je n\'ai trouvé qu\'une page Facebook pour Variante Clim, à Ducos.', vl.apercu_url) }] });
    const oV = db.tables.hq_outbox.filter(function (o) { return o.lead_id === vl.id; }).pop();
    assert.ok(/ok/.test(okV) && oV && oV.angle === 'v:' + vAttendue.id + ' facebook' && db.tables.hq_leads.find(function (l) { return l.id === vl.id; }).data.variante === vAttendue.id, 'l\'email porte la variante du prospect, notée sur lui : ' + okV + ' | ' + (oV && oV.angle));
    const Q = require('../lib/qualite');
    assert.ok(/Emma, mon assistante IA, s'occupe des réponses\.\nRépondez STOP pour ne plus recevoir de message\.$/.test(oV.body) && Q.avecPied(oV.body) === oV.body, 'bas de page du premier email : la ligne sur Emma, l\'assistante IA, puis STOP (une seule fois)');
    // D. la même première phrase qu'un email récent : refusée ; les formules qui sonnent robot, le jargon, les « !! » aussi
    const vl2 = await prospectTest('autre-clim', 'Autre Clim');
    const meme = await exR.rediger_emails({ emails: [{ lead_id: vl2.id, objet: 'Le site de Autre Clim', corps: corpsTest('Je n\'ai trouvé qu\'une page Facebook pour Autre Clim, à Ducos.', vl2.apercu_url) }] });
    assert.ok(/même première phrase/.test(meme), 'une ouverture déjà utilisée (au nom près) est refusée : ' + meme);
    const robot = await exR.rediger_emails({ emails: [{ lead_id: vl2.id, objet: 'Le site de Autre Clim', corps: corpsTest('Je me permets de vous écrire car Autre Clim n\'a pas de site, et votre visibilité en ligne compte !!', vl2.apercu_url) }] });
    assert.ok(/formule toute faite/.test(robot) && /jargon/.test(robot) && /exclamation/.test(robot), 'formule robot, jargon et « !! » refusés : ' + robot);
    const okV2 = await exR.rediger_emails({ emails: [{ lead_id: vl2.id, objet: 'Le site de Autre Clim', corps: corpsTest('Autre Clim apparaît sur Google à Ducos, mais aucun site ne montre vos chantiers.', vl2.apercu_url) }] });
    assert.ok(/ok/.test(okV2), 'une ouverture propre à lui passe : ' + okV2);
    assert.ok(Q.ouverture('Bonjour, je n\'ai trouvé qu\'une page Facebook pour Clim Un.\n\nhttps://apercu.exemple.fr/clim-un', 'Clim Un') !== Q.ouverture('Bonjour, votre site ne s\'ouvre pas sur un téléphone.', 'Clim Deux')
      && Q.ouverture('J\'ai vu que M. Dupont a ouvert un garage à Ducos.', 'Garage A') !== Q.ouverture('J\'ai vu que M. Larcher pose des clims au Robert.', 'Clim B')
      && Q.ouverture('Bonjour M. Dupont,\n\nJe n\'ai trouvé qu\'une page Facebook pour Clim Un.', 'Clim Un') === Q.ouverture('Bonjour,\nJe n\'ai trouvé qu\'une page Facebook pour Clim Deux.', 'Clim Deux')
      && Q.premierePhrase('Bonjour,\n\nJ\'ai préparé votre site : https://apercu.exemple.fr/x. Il est en ligne.') === 'J\'ai préparé votre site : lien.', 'ouverture : salutation sur la même ligne gardée, « M. » ne coupe pas la phrase, « Bonjour M. Dupont, » ne cache rien, un lien ne coupe pas la phrase');
    // E. Emma : qui a reçu le premier email (son bas de page le dit) lit une réponse écrite comme par une personne ; qui n'a
    // jamais été prévenu (il écrit le premier) lit une fois la ligne « Emma, l'assistante IA de Louis »
    const exEm = tools.executeurs({ db: db, agent: ag('reponses'), agents: env.agents, budget: env.budget, compteurs: C0(), lirePage: async function () { return {}; } });
    const ibIA = (await db.insert('hq_inbox', { message_id: '<ia@test.mq>', lead_id: vl.id, from_email: 'contact@variante-clim.fr', subject: 'Re: Le site de Variante Clim', body: 'Combien ça coûte ?', kind: 'reponse', status: 'nouveau', data: { confiance: 'fil' }, received_at: new Date().toISOString() }))[0];
    const corpsPrix = 'Bonjour,\n\nLa formule Vitrine est à 990 € en une fois, hébergement compris la première année. Je vous prépare la commande ?\n\n';
    const naturel = await exEm.repondre({ reponse_id: ibIA.id, corps: corpsPrix + 'Emma\nNovalemo, sites internet en Martinique' });
    assert.ok(!(naturel && naturel.erreur), 'déjà prévenu par le premier email : Emma signe « Emma », sans le redire : ' + JSON.stringify(naturel));
    const inconnu = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'wa:+596696777888', source: 'whatsapp', name: 'Contact WhatsApp', island: 'MQ', phone: '+596696777888', status: 'repondu', score: 50 }))[0];
    const waIn = async function (k, texte) { return (await db.insert('hq_inbox', { message_id: 'wa:test-ia-' + k, lead_id: inconnu.id, from_email: 'wa:+596696777888', subject: 'WhatsApp', body: texte, kind: 'reponse', status: 'nouveau', data: { canal: 'whatsapp', confiance: 'whatsapp' }, received_at: new Date().toISOString() }))[0]; };
    const w1i = await waIn(1, 'Bonjour, c\'est combien ?');
    const w1 = await exEm.repondre({ reponse_id: w1i.id, corps: 'Bonjour, la Vitrine est à 990 € en une fois. Je vous prépare la commande ?' });
    const w1b = await exEm.repondre({ reponse_id: w1i.id, corps: 'Bonjour, la Vitrine est à 990 € en une fois. Je vous prépare la commande ?\nEmma, l\'assistante IA de Louis' });
    const w2 = await exEm.repondre({ reponse_id: (await waIn(2, 'Oui vas-y')).id, corps: 'Parfait, je te prépare ça tout de suite.' });
    assert.ok(/assistante IA/.test((w1 && w1.erreur) || '') && !(w1b && w1b.erreur) && !(w2 && w2.erreur), 'jamais prévenu : sa première réponse le dit en une ligne, les suivantes n\'ont plus à le redire (et elle tutoie qui la tutoie) : ' + JSON.stringify([w1, w1b, w2]));
    // F. les résultats de chaque variante, le verdict après 25 envois, et Colette qui remplace la moins bonne
    const lot = await db.insert('hq_leads', Array.from({ length: 60 }, function (x, k) { return { company_id: 'novalemo', dedupe: 'test:lot:' + k, source: 'maps', name: 'Lot ' + k, island: 'MQ', email: 'lot' + k + '@test-lot.fr', status: 'contacte', score: 50 }; }));
    await db.insert('hq_outbox', lot.map(function (l, k) { return { lead_id: l.id, agent_id: 'redacteur', to_email: l.email, subject: 'Le site de ' + l.name, body: 'x', step: 1, angle: k < 30 ? 'v:A apercu' : 'v:B apercu', status: 'envoye', kind: 'prospection', sent_at: new Date(Date.now() - 2 * 86400000).toISOString() }; }), { returning: false });
    await db.insert('hq_inbox', lot.filter(function (l, k) { return k < 6 || k === 30; }).map(function (l, k) { return { message_id: '<lot' + l.id + '@test>', lead_id: l.id, from_email: l.email, subject: 'Re: Le site', body: 'Réponse', kind: 'reponse', intent: k < 2 ? 'interesse' : k < 6 ? 'question' : 'pas_interesse', status: 'traite', received_at: new Date().toISOString() }; }), { returning: false });
    const res1 = await E.resultats(db);
    const A1 = res1.find(function (v) { return v.id === 'A'; }), B1 = res1.find(function (v) { return v.id === 'B'; });
    assert.ok(A1.envoyes >= 30 && A1.reponses >= 6 && A1.verdict === 'en_tete' && B1.envoyes >= 30 && B1.verdict === 'a_retirer', 'A en tête, B à retirer : ' + JSON.stringify([A1, B1]));
    dus(['plume']);
    const cCo = await runtime.cycle({ db: db, agentId: 'plume', secondes: 120 });
    const ec1 = await E.lire(db);
    const B2 = ec1.variantes.find(function (v) { return v.id === 'B'; }), C2 = ec1.variantes.find(function (v) { return v.id === 'C'; });
    assert.ok(B2.statut === 'retiree' && C2 && C2.statut === 'test' && C2.par === 'plume' && E.actives(ec1).length === 2 && ec1.historique.length === 1 && db.tables.hq_messages.some(function (m) { return m.from_id === 'plume' && m.to_id === 'emailing' && /Pôle écriture/.test(m.subject || ''); }), 'Colette retire B, met C en test et prévient Ana : ' + JSON.stringify(cCo.passages.map(function (p) { return p.resume; })));
    // ses limites : consigne trop courte, charte trop courte ou avec un tiret long, 3 variantes au plus, au moins une
    assert.ok((await E.regler(db, { ajouter: { nom: 'Court', consigne: 'trop court' } }, 'test')).erreur, 'consigne trop courte refusée');
    assert.ok((await E.regler(db, { charte: 'Écris court.' }, 'test')).erreur && (await E.regler(db, { charte: 'Écris court, une idée par phrase, des mots de tous les jours — et une seule question à la fin. '.repeat(4) }, 'test')).erreur, 'charte trop courte, ou avec un tiret long, refusée');
    assert.ok((await E.regler(db, { ajouter: { nom: 'Le prix d\'abord', consigne: 'Le prix dès la deuxième phrase, puis le lien de son aperçu, puis la question finale en un mot.' } }, 'test')).ok, 'une troisième variante entre en test');
    assert.ok(/3 variantes/.test((await E.regler(db, { ajouter: { nom: 'Encore une', consigne: 'Une consigne assez longue pour passer le contrôle de longueur minimale.' } }, 'test')).erreur || ''), 'trois variantes en test au plus');
    await E.regler(db, { retirer: 'C' }, 'test'); await E.regler(db, { retirer: 'D' }, 'test');
    assert.ok(/au moins une/.test((await E.regler(db, { retirer: 'A' }, 'test')).erreur || '') && E.actives(await E.lire(db)).length === 1, 'il reste toujours une variante en test');
    const echange = await E.regler(db, { charte: '', retirer: 'A', ajouter: { nom: 'Trois lignes', consigne: 'Trois lignes : ce que tu as vu sur lui, le lien de son aperçu, la question finale en un mot.' } }, 'test');
    const ecE = await E.lire(db);
    assert.ok(echange.ok && E.actives(ecE).map(function (v) { return v.id; }).join() === 'E', 'charte vide ignorée, retirer et ajouter dans le même réglage (une seule variante active) : ' + JSON.stringify(echange));
    await E.regler(db, { ajouter: { nom: 'Le constat, version courte', consigne: 'Le problème constaté en une phrase, le lien de son aperçu, le prix, la question finale en un mot.' } }, 'test');
    const vl3 = await prospectTest('troisieme-clim', 'Troisième Clim');
    await exR.lister_leads({ statut: 'a_contacter', limite: 20 });
    const notee = db.tables.hq_leads.find(function (l) { return l.id === vl3.id; }).data.variante;
    await E.regler(db, { retirer: notee, ajouter: { nom: 'Encore une idée', consigne: 'Une question d\'abord sur ses clients, puis le lien de son aperçu, puis le prix en une phrase.' } }, 'test');
    await exR.rediger_emails({ emails: [{ lead_id: vl3.id, objet: 'Le site de Troisième Clim', angle: 'facebook', corps: corpsTest('Troisième Clim a une belle fiche Google au Lamentin, mais personne ne peut voir vos réalisations.', vl3.apercu_url) }] });
    const o3 = db.tables.hq_outbox.filter(function (o) { return o.lead_id === vl3.id; }).pop();
    assert.ok(notee && o3 && o3.angle === 'v:' + notee + ' facebook', 'variante retirée entre la liste et l\'email : l\'email reste compté sous celle que la rédactrice a suivie : ' + (o3 && o3.angle) + ' / ' + notee);
    // G. le palier monte avec l'ancienneté de la boîte, la santé l'accélère ou le freine, le plafond de Louis reste le plafond
    const il = function (j) { return new Date(Date.now() - j * 86400000).toISOString(); };
    assert.deepStrictEqual([0, 3, 7, 14, 21, 30, 90].map(BX.palier), [8, 12, 18, 25, 32, 40, 40], 'palier : 8 par jour au départ, 40 au bout d\'un mois');
    assert.ok(BX.jugerSante(10, 3, 2, 0).facteur === 1 && BX.jugerSante(40, 2, 0, 1).facteur === 0.5 && BX.jugerSante(40, 1, 1, 1).facteur === 0.64 && BX.jugerSante(40, 0, 2, 0).facteur === 0.6 && BX.jugerSante(40, 0, 0, 3).facteur === 1.25, 'santé : jugée après 25 envois, rebonds et STOP freinent, réponses sans signal négatif accélèrent');
    assert.ok(BX.quota({ debut: il(40), sante: { facteur: 1.25 } }, { emails_jour: 50 }) === 50 && BX.quota({ debut: il(40), sante: { facteur: 0.5 } }, { emails_jour: 50 }) === 20 && BX.quota({ debut: il(1) }, { emails_jour: 50 }) === 8 && BX.quota({ debut: il(40), sante: { facteur: 1.25 } }, { emails_jour: 30 }) === 30 && BX.quota({ debut: il(40) }, { emails_jour: 0 }) === 0, 'quota du jour : palier fois santé, jamais au-delà du plafond de Louis, zéro veut dire zéro');
    const db2 = DB.memory();
    await db2.insert('hq_outbox', Array.from({ length: 40 }, function (x, k) { return { to_email: 'b' + k + '@exemple-mq.fr', subject: 's', body: 'b', status: 'envoye', kind: 'prospection', step: 1, sent_at: il(2) }; }), { returning: false });
    await db2.insert('hq_inbox', [0, 1].map(function (k) { return { message_id: '<rb' + k + '@x>', from_email: 'mailer-daemon@exemple-mq.fr', subject: 'Undeliverable', body: 'x', kind: 'rebond', status: 'traite', data: { dur: true }, received_at: il(1) }; }), { returning: false });
    const e2 = await BX.surveiller(db2, { debut: il(40), sante: { facteur: 1, mesure_le: il(1) } }, { emails_jour: 50 });
    assert.ok(e2.sante && e2.sante.facteur === 0.5 && e2.sante.niveau === 'fatigue' && BX.quota(Object.assign({ debut: il(40) }, e2), { emails_jour: 50 }) === 20 && (db2.tables.hq_messages || []).some(function (m) { return m.to_id === 'louis' && /fatigue/.test(m.subject || ''); }), 'la boîte fatigue (5 % de rebonds) : le palier baisse tout seul, Louis prévenu une fois : ' + JSON.stringify(e2.sante));
    const db4 = DB.memory();
    await db4.insert('hq_outbox', Array.from({ length: 40 }, function (x, k) { return { to_email: 's' + k + '@exemple-mq.fr', subject: 's', body: 'b', status: 'envoye', kind: 'prospection', step: 1, sent_at: il(2) }; }), { returning: false });
    const l4 = await db4.insert('hq_leads', [{ dedupe: 'a', name: 'A', status: 'repondu' }, { dedupe: 'b', name: 'B', status: 'repondu' }, { dedupe: 'c', name: 'C', status: 'client' }]);
    await db4.insert('hq_inbox', [
      { message_id: '<a1>', lead_id: l4[0].id, from_email: 'a@exemple-mq.fr', kind: 'reponse', intent: 'question', received_at: il(1) },
      { message_id: '<a2>', lead_id: l4[0].id, from_email: 'a@exemple-mq.fr', kind: 'reponse', intent: 'question', received_at: il(1) },
      { message_id: '<b1>', lead_id: l4[1].id, from_email: 'b@exemple-mq.fr', kind: 'reponse', intent: 'stop', received_at: il(1) },
      { message_id: '<c1>', lead_id: l4[2].id, from_email: 'c@exemple-mq.fr', kind: 'reponse', intent: 'question', received_at: il(1) }
    ], { returning: false });
    const s4 = await BX.mesurerSante(db4);
    assert.ok(s4.reponses === 1 && s4.stop === 1 && s4.facteur === 0.85 && s4.niveau === 'fatigue', 'santé : deux emails du même prospect font une réponse, un « retirez-moi » classé STOP est un STOP, un client ne compte pas : ' + JSON.stringify(s4));
    // H. une réponse attend son heure : quelques minutes après le message, jamais à la seconde
    const dW = ENV.delaiReponse({ id: 7, to_email: 'wa:+596696000000' }), dM = ENV.delaiReponse({ id: 7, to_email: 'client@exemple-mq.fr' });
    assert.ok(dW >= 90000 && dW <= 200000 && dM >= 360000 && dM <= 1080000 && ENV.delaiReponse({ id: 7, to_email: 'client@exemple-mq.fr' }) === dM, 'délais : WhatsApp 1 min 30 à 3 min 20, email 6 à 18 min, le même à chaque passage');
    ENV.sansDelai(false);
    const ib2 = (await db2.insert('hq_inbox', { message_id: '<q@exemple-mq.fr>', from_email: 'client@exemple-mq.fr', subject: 'Question', body: 'Combien ?', kind: 'reponse', status: 'traite', received_at: new Date().toISOString() }))[0];
    const r2 = (await db2.insert('hq_outbox', { to_email: 'client@exemple-mq.fr', subject: 'Re: Question', body: 'La réponse.', step: 1, status: 'pret', kind: 'reponse', inbox_id: ib2.id }))[0];
    partis.length = 0;
    await ENV.run({ db: db2, budget: { emails_jour: 50 }, limite: Date.now() + 30000, toujours: true, conversation: true });
    const avantHeure = db2.tables.hq_outbox.find(function (o) { return o.id === r2.id; }).status;
    db2.tables.hq_inbox.find(function (x) { return x.id === ib2.id; }).received_at = new Date(Date.now() - ENV.delaiReponse(r2) + 1500).toISOString();
    const t1 = Date.now();
    await ENV.run({ db: db2, budget: { emails_jour: 50 }, limite: Date.now() + 40000, toujours: true, conversation: true });
    const attendu = Date.now() - t1;
    const ib5 = (await db2.insert('hq_inbox', { message_id: '<avance@exemple-mq.fr>', from_email: 'avance@exemple-mq.fr', subject: 'Question', body: 'Et le prix ?', kind: 'reponse', status: 'traite', received_at: new Date(Date.now() + 2 * 3600000).toISOString() }))[0];
    db2.tables.hq_inbox.find(function (x) { return x.id === ib5.id; }).created_at = new Date(Date.now() - 30 * 60000).toISOString();
    const r5 = (await db2.insert('hq_outbox', { to_email: 'avance@exemple-mq.fr', subject: 'Re: Question', body: 'Le prix.', step: 1, status: 'pret', kind: 'reponse', inbox_id: ib5.id }))[0];
    await ENV.run({ db: db2, budget: { emails_jour: 50 }, limite: Date.now() + 30000, toujours: true, conversation: true });
    const r5fin = db2.tables.hq_outbox.find(function (o) { return o.id === r5.id; }).status;
    ENV.sansDelai(true);
    assert.ok(avantHeure === 'pret' && db2.tables.hq_outbox.find(function (o) { return o.id === r2.id; }).status === 'envoye' && attendu >= 1000 && r5fin === 'envoye', 'pas encore son heure : elle attend ; due dans une seconde et demie : le passage l\'attend puis l\'envoie ; horloge de l\'expéditeur en avance : comptée depuis la relève : ' + JSON.stringify([avantHeure, attendu, r5fin]));
    // I. une base de la version 7 : les plafonds restés aux anciennes valeurs par défaut sont relevés, ceux de Louis gardés ;
    // la stratégie d'Emma suit la nouvelle règle ; Colette est recrutée
    const db3 = DB.memory();
    await db3.insert('hq_config', [{ key: 'seed', value: { version: 7 } }, { key: 'budget', value: { jour_usd: 2, emails_jour: 25, apercus_jour: 15, envoi_auto: true } }], { returning: false });
    await db3.insert('hq_agents', { id: 'reponses', company_id: 'novalemo', parent_id: 'emailing', name: 'Emma', title: 'x', tier: 'agent', kind: 'llm', model: 'smart', mission: 'x', charter: 'x', playbook: 'ma stratégie à moi', tools: [], cadence_min: 60, status: 'idle', seat: 1 }, { returning: false });
    const s3 = await runtime.semer(db3);
    const b3 = db3.tables.hq_config.find(function (c) { return c.key === 'budget'; }).value, emma3 = db3.tables.hq_agents.find(function (a) { return a.id === 'reponses'; });
    assert.ok(s3.seme && b3.emails_jour === 50 && b3.apercus_jour === 15 && b3.jour_usd === 1 && b3.mois_usd === 25 && /assistante IA/.test(emma3.playbook) && /assistante IA/.test(emma3.charter) && db3.tables.hq_agents.some(function (a) { return a.id === 'plume'; }) && db3.tables.hq_messages.some(function (m) { return m.to_id === 'louis' && m.subject === 'Plafonds relevés' && /25 à 50/.test(m.body) && !/aperçus/.test(m.body); }), 'version 8 : plafond par défaut relevé (Louis prévenu), celui de Louis gardé, version 19 : 1 $ par jour et 25 $ par mois au plus, stratégie d\'Emma à jour, Colette recrutée : ' + JSON.stringify(b3));
    // J. le retour de Louis sur un email va à la rédactrice et au pôle écriture
    await agir('email', { id: oV.id, retour: 'Trop long : va plus vite au lien.' });
    assert.ok(db.tables.hq_messages.some(function (m) { return m.from_id === 'louis' && m.to_id === 'plume' && /plus vite au lien/.test(m.body || ''); }) && db.tables.hq_knowledge.some(function (k) { return k.agent_id === 'redacteur' && /plus vite au lien/.test(k.content || ''); }), 'le retour de Louis : une règle pour Chloé, et Colette prévenue pour la charte');
    console.log('Pôle écriture OK : charte pour ceux qui écrivent, variantes réparties et notées, verdict après 25 envois, Colette remplace la moins bonne, formules robot et ouvertures répétées refusées, Emma IA dite une fois (bas du premier email), palier qui suit la santé de la boîte, réponses à l\'heure humaine, plafonds relevés');
  }
  // 32. LE NOUVEAU MOTEUR DES SITES : la bibliothèque des rubriques (chaque variante contrôlée sur chaque fiche d'exemple),
  // l'assembleur (même fiche même site, voisins différents, choix du constructeur gardé s'il tient), la phase de test
  // (aucun premier email), la priorité aux entreprises sans site, plus jamais d'adresse devinée, Miranda (regard, verdict,
  // reprises, abandon, et un site non validé qui ne part pas)
  {
    const BR = require('../lib/sites/rubriques'), CO = require('../lib/sites/composition'), RD = require('../lib/sites/rendu'), PHs = require('../lib/sites/phase'), CR = require('../lib/jobs/critique'), PU = require('../lib/sites/publication'), DEMO = require('../lib/jobs/demo'), ENV = require('../lib/jobs/envoi');
    const VT = require('./vitrine'), RB = require('./rubriques');
    // A. la bibliothèque : chaque variante se rend proprement, sur chaque fiche et chaque surface
    const ctl = RB.controler();
    assert.ok(ctl.defauts.length === 0 && ctl.variantes >= 18 && BR.ERREURS.length === 0, 'bibliothèque des rubriques sans défaut : ' + ctl.variantes + ' variantes, ' + ctl.defauts.slice(0, 5).join(' | '));
    BR.RUBRIQUES.forEach(function (r) { assert.ok(BR.PAR_RUBRIQUE[r].length >= 1, 'au moins une variante pour ' + r); });
    // B. l'assembleur : même fiche, même composition ; des voisins qui ne se ressemblent pas ; le choix du constructeur gardé
    const ex = VT.exemple('clim');
    const cx = RD.contexte({ slug: 'a', spec: ex }, { mode: 'apercu' }).ctx;
    const k1 = CO.composer(ex, cx, {}), k2 = CO.composer(ex, cx, {});
    assert.ok(JSON.stringify(k1) === JSON.stringify(k2) && k1.blocs[0].rubrique === 'nav' && k1.blocs[k1.blocs.length - 1].rubrique === 'pied' && k1.blocs.some(function (b) { return b.rubrique === 'contact'; }), 'même fiche, même composition (en-tête, contact, pied)');
    const voisins = [];
    for (let k = 0; k < 6; k++) { const sp = Object.assign({}, ex, { nom: 'Clim Voisine ' + k }); const c = RD.contexte({ slug: 'v' + k, spec: sp }, { mode: 'apercu' }).ctx; voisins.push(CO.composer(sp, c, { recents: voisins.slice() })); }
    const sig = voisins.map(CO.signature);
    assert.ok(new Set(sig).size === sig.length, 'six voisins du même métier, six compositions différentes : ' + sig.join(' / '));
    // v3 : le template demandé (constructeur, Louis) est gardé ; une photo là : son ouverture photo ; sans photo : une
    // ouverture faite pour s'en passer ; jamais une variante retirée (gadget, numéro géant), une page courte, un seul contact
    assert.strictEqual(CO.composer(Object.assign({}, ex, { compo: { choix: { template: 'galion' } } }), cx, {}).template, 'galion', 'le template demandé est gardé');
    const kP = CO.composer(Object.assign({}, ex, { compo: { choix: { template: 'pitons' } } }), cx, {});
    assert.strictEqual(kP.blocs.find(function (b) { return b.rubrique === 'hero'; }).id, 'hero.x-plein', 'une photo est là : le template ouvre sur elle');
    const vide = Object.assign({}, VT.exemple('conseil'));
    const cv = RD.contexte({ slug: 'c', spec: vide }, { mode: 'apercu' }).ctx;
    const kV = CO.composer(Object.assign({}, vide, { compo: { choix: { template: 'pitons' } } }), cv, {});
    assert.ok(BR.VARIANTES[kV.blocs.find(function (b) { return b.rubrique === 'hero'; }).id].photo !== 'oui' && BR.VARIANTES[CO.composer(vide, cv, {}).blocs.find(function (b) { return b.rubrique === 'hero'; }).id].photo !== 'oui', 'sans aucune photo : une ouverture faite pour s\'en passer');
    const k3 = CO.composer(Object.assign({}, ex, { compo: { choix: { hero: 'hero.fraicheur', contact: 'contact.geant', pied: 'pied.defile' } } }), cx, {});
    assert.ok(k3.template && k3.blocs.every(function (b) { return BR.VARIANTES[b.id].x && !BR.retiree(b.id); }) && k3.blocs.length <= 9 && k3.blocs.filter(function (b) { return b.rubrique === 'contact'; }).length === 1, 'v3 : un template, ses sections, rien de retiré, un seul contact : ' + k3.blocs.map(function (b) { return b.id; }).join(' '));
    const hK3 = RD.rendre({ slug: 'k3', spec: Object.assign({}, ex, { compo: k3 }) }, { mode: 'apercu' }).files[0].data;
    const numero = (hK3.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').match(/0596 50 10 20/g) || []).length;
    assert.ok(numero >= 1 && numero <= 4 && !/fond:#0|--fond:#1/.test(hK3), 'le numéro paraît là où il sert, pas sept fois, et la page est claire : ' + numero);
    assert.ok(VT.exemple('clim').faq.length === 3 && require('../lib/sites/rubriques/outils').faqDe({ faq: [{ q: 'Le devis est payant ?', r: 'Nous vous le dirons au téléphone selon votre demande. Contactez-nous pour en discuter.' }, { q: 'Le week-end ?', r: 'Oui, tous les jours. Appelez-nous pour organiser le passage.' }] }).map(function (x) { return x.r; }).join('|') === 'Oui, tous les jours.', 'une FAQ répond : « appelez-nous » n\'est pas une réponse');
    // les 40 templates : complets, chacun rendu sans défaut sur chaque fiche d'exemple, jamais un fond sombre
    const TPL = require('../lib/sites/templates');
    assert.ok(TPL.TEMPLATES.length >= 40 && new Set(TPL.TEMPLATES.map(function (x) { return x.id; })).size === TPL.TEMPLATES.length, 'quarante templates distincts');
    const defautsT = [];
    TPL.TEMPLATES.forEach(function (x) {
      Object.keys(VT.EXEMPLES).forEach(function (e) {
        const sp = VT.exemple(e), cx2 = RD.contexte({ slug: 'tpl-' + e, spec: sp }, { mode: 'apercu' }).ctx;
        const k = CO.composer(sp, cx2, { choix: { template: x.id } });
        let r;
        try { r = RD.rendre({ slug: 'tpl-' + e, spec: sp }, { mode: 'apercu', compo: k }); } catch (err) { defautsT.push(x.id + '/' + e + ' : ' + err.message); return; }
        const html = r.files[0].data, vis = html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
        if (r.erreurs.length) defautsT.push(x.id + '/' + e + ' : ' + r.erreurs.join(' | '));
        if (k.template !== x.id) defautsT.push(x.id + '/' + e + ' : template non gardé');
        ['nav', 'hero', 'contact', 'pied'].forEach(function (rb) { if (!k.blocs.some(function (b) { return b.rubrique === rb; })) defautsT.push(x.id + '/' + e + ' : pas de ' + rb); });
        if (/undefined|NaN|\[object Object\]/.test(vis)) defautsT.push(x.id + '/' + e + ' : texte cassé');
        if ((vis.match(/<h1\b/g) || []).length !== 1) defautsT.push(x.id + '/' + e + ' : un h1, un seul');
        if (!/<body class="clair /.test(html) || !new RegExp('\\bk-' + x.style + '\\b').test(html)) defautsT.push(x.id + '/' + e + ' : page sombre ou style absent');
      });
    });
    assert.deepStrictEqual(defautsT.slice(0, 6), [], 'les 40 templates se rendent sur les huit fiches d\'exemple');
    // les découpes (planche de Louis) : la forme du template, entre deux fonds différents dont le dessous est une couleur,
    // deux au plus, seulement là où elle tient ; dessinée sur la page avec sa feuille ; « aucune » et la critique (dc:forme)
    // l'enlèvent ; jamais avec les panneaux, qui détachent déjà chaque section
    const DCm = require('../lib/sites/rubriques/decoupes');
    const B0 = function (id) { return 'r-' + id.replace(/\./g, '-') + ' '; };
    assert.ok(DCm.IDS.length === 18 && DCm.IDS.every(function (id) { const x = DCm.svg(id); return /^<svg viewBox="0 0 1440 \d+"/.test(x) && /<(path|circle)\b/.test(x) && !/NaN|undefined/.test(x); }) && Object.keys(DCm.MARGES).every(function (id) { return BR.VARIANTES[id]; }), 'dix-huit découpes dessinées, les marges mesurées sont celles de vraies sections');
    const defautsD = [];
    let poseesD = 0;
    TPL.TEMPLATES.filter(function (x) { return x.decoupe || x.panneaux; }).forEach(function (x) {
      Object.keys(VT.EXEMPLES).forEach(function (e) {
        const sp = VT.exemple(e), cx2 = RD.contexte({ slug: 'dc-' + e, spec: sp }, { mode: 'apercu' }).ctx;
        const k = CO.composer(sp, cx2, { choix: { template: x.id } });
        const avec = k.blocs.filter(function (b) { return b.dc; });
        if (avec.length > 2) defautsD.push(x.id + '/' + e + ' : plus de deux découpes');
        if (x.panneaux && avec.length) defautsD.push(x.id + '/' + e + ' : découpe avec des panneaux');
        avec.forEach(function (b) { const a = k.blocs[k.blocs.indexOf(b) - 1]; if (b.dc !== x.decoupe.forme || !DCm.possible(b.dc, a.surface, b.surface) || !DCm.tient(b.dc, a.id)) defautsD.push(x.id + '/' + e + ' : découpe mal posée sous ' + a.id); });
        const rD = RD.rendre({ slug: 'dc-' + e, spec: sp }, { mode: 'apercu', compo: k }), html = rD.files[0].data;
        // (une section qui ne se rend pas, la note déjà montrée plus haut, passe sa découpe à la suivante, si elle y tient)
        const dessinees = html.match(/<div class="dc dc-[a-z-]+( dc-inv)?" aria-hidden="true" style="color:var\(--[a-z]+\)"><svg /g) || [];
        poseesD += dessinees.length;
        if (dessinees.length > 2 || (dessinees.length && (x.panneaux || html.indexOf('.dc-' + x.decoupe.forme + '{--dc-h:') < 0 || !/<\/section><div class="dc /.test(html)))) defautsD.push(x.id + '/' + e + ' : découpe mal dessinée (' + dessinees.length + ')');
        const rendue = function (b) { return new RegExp('<section class="r ' + B0(b.id)).test(html); };
        if (avec.some(function (b) { return rendue(b) && rendue(k.blocs[k.blocs.indexOf(b) - 1]); }) && !dessinees.length) defautsD.push(x.id + '/' + e + ' : découpe prévue entre deux sections rendues, et perdue');
        if (x.panneaux && !/<body class="[^"]*\bpn\b/.test(html)) defautsD.push(x.id + '/' + e + ' : panneaux absents');
        const kA = CO.composer(sp, cx2, { choix: { template: x.id, decoupe: 'aucune' } }), kE = CO.composer(sp, cx2, { choix: { template: x.id }, eviter: ['dc:' + (x.decoupe && x.decoupe.forme)] });
        if (kA.blocs.some(function (b) { return b.dc; }) || kE.blocs.some(function (b) { return b.dc; })) defautsD.push(x.id + '/' + e + ' : découpe refusée mais posée');
      });
    });
    assert.deepStrictEqual(defautsD.slice(0, 6), [], 'les découpes des templates : bien posées, dessinées, retirables');
    assert.ok(poseesD >= 60, 'les templates à découpe en posent vraiment (' + poseesD + ')');
    // le constructeur peut demander une forme qui raconte le métier (des gouttes pour un glacier), même sur un template sans découpe
    const exG = VT.exemple('table'), cxG = RD.contexte({ slug: 'dc-g', spec: exG }, { mode: 'apercu' }).ctx;
    const kG = CO.composer(exG, cxG, { choix: { template: 'colombo', decoupe: 'gouttes' } });
    assert.ok(kG.blocs.some(function (b) { return b.dc === 'gouttes'; }) && kG.choix.decoupe === 'gouttes' && /class="dc dc-gouttes/.test(RD.rendre({ slug: 'dc-g', spec: exG }, { mode: 'apercu', compo: kG }).files[0].data), 'une découpe demandée par le constructeur est posée et gardée dans le choix');
    // les grilles du bento : une aire rectangulaire par photo, plus le titre
    const GR = require('../lib/sites/rubriques/x-formes').GRILLES;
    Object.keys(GR).forEach(function (n) {
      const rangs = GR[n].aires.map(function (l) { return l.split(' '); }), lettres = Array.from(new Set([].concat.apply([], rangs)));
      const rect = function (l) { const c = []; rangs.forEach(function (r, y) { r.forEach(function (x, xx) { if (x === l) c.push([xx, y]); }); }); const xs = c.map(function (q) { return q[0]; }), ys = c.map(function (q) { return q[1]; }); return (Math.max.apply(null, xs) - Math.min.apply(null, xs) + 1) * (Math.max.apply(null, ys) - Math.min.apply(null, ys) + 1) === c.length; };
      assert.ok(rangs.every(function (r) { return r.length === GR[n].col; }) && lettres.length === Number(n) + 1 && lettres.every(rect), 'bento de ' + n + ' photos : une aire rectangulaire par tuile');
    });
    // l'en-tête est posé sur le haut de page : transparent tant qu'on n'a pas défilé (sinon, sur une photo, son texte blanc
    // disparaît sur une bande claire)
    BR.PAR_RUBRIQUE.nav.filter(function (v) { return v.x; }).forEach(function (v) { assert.ok(/\.r\.r-nav-x-[a-z]+\{[^}]*background:transparent/.test(typeof v.css === 'function' ? v.css() : v.css), v.id + ' : en-tête transparent sur le haut de page'); });
    // C. la phase de test : aucun premier email ni relance, rien de rédigé ; les réponses continuent
    await PHs.ecrire(db, 'test', 'sim');
    env = await runtime.charger(db);
    const chloeT = env.agents.find(function (a) { return a.id === 'redacteur'; });
    const exT = tools.executeurs({ db: db, agent: chloeT, agents: env.agents, budget: env.budget, compteurs: C0() });
    const lt = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:phase', source: 'maps', name: 'Phase Test', sector: 'plombier', island: 'MQ', commune: 'Ducos', email: 'phase@test-mq.fr', email_source: 'site', status: 'a_contacter', score: 70, apercu_etat: 'publie' }))[0];
    const rT = await exT.rediger_emails({ emails: [{ lead_id: lt.id, objet: 'Le site de Phase Test', corps: 'Bonjour' }] });
    assert.ok(/phase de test/.test(JSON.stringify(rT)), 'phase de test : rien de rédigé');
    const pretT = (await db.insert('hq_outbox', { lead_id: lt.id, to_email: 'phase@test-mq.fr', subject: 'x', body: 'y\nSTOP', status: 'pret', kind: 'prospection', step: 1 }))[0];
    const eT = await ENV.run({ db: db, budget: env.budget, limite: Date.now() + 60000, toujours: true, espacement: 0 });
    const eT2 = await ENV.run({ db: db, budget: env.budget, limite: Date.now() + 60000, toujours: true, espacement: 0 });
    assert.ok(!/prospection envoy/.test(eT.resume + eT2.resume) && db.tables.hq_outbox.find(function (o) { return o.id === pretT.id; }).status === 'pret', 'phase de test : un email déjà prêt attend, rien ne part (les réponses, si) : ' + eT.resume + ' | ' + eT2.resume);
    db.tables.hq_outbox = db.tables.hq_outbox.filter(function (o) { return o.id !== pretT.id; });
    // D. la priorité : pas de site d'abord, puis un site vraiment mauvais
    assert.ok(PHs.rang({ site_state: 'aucun' }) === 0 && PHs.rang({ site_state: 'reseau' }) === 0 && PHs.rang({ site_state: 'douteux', data: { audit: { defauts: ['vieux', 'pas mobile'] } } }) === 1 && PHs.rang({ site_state: 'douteux', data: { audit: { defauts: [], mentions_legales: true } } }) === 2, 'priorité : sans site, puis site vraiment mauvais');
    // E. une adresse devinée n'est jamais écrite à froid
    await PHs.ecrire(db, 'envoi', 'sim');
    const ld = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:devine', source: 'domaines', name: 'Devine Test', island: 'MQ', email: 'contact@devine-test.fr', email_source: 'devine', phone: '+596696101010', status: 'a_contacter', score: 70, apercu_etat: 'publie' }))[0];
    const rD = await exT.rediger_emails({ emails: [{ lead_id: ld.id, objet: 'Le site', corps: 'Bonjour' }] });
    assert.ok(/devinée/.test(JSON.stringify(rD)) && db.tables.hq_leads.find(function (l) { return l.id === ld.id; }).status === 'a_appeler', 'adresse devinée : jamais écrite, le prospect passe en appel');
    // F. Miranda : son regard est branché (secret du cron), elle juge, fait refaire, valide ; un site non validé ne part pas
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    assert.ok(require('../api/regard').urlPermise('https://novalemo-martinique.vercel.app/a/clim-1a2b/') && !require('../api/regard').urlPermise('http://novalemo-martinique.vercel.app/a/clim-1a2b/') && !require('../api/regard').urlPermise('https://exemple.fr/a/x/') && !require('../api/regard').urlPermise('https://novalemo-martinique.vercel.app/api/x'), 'le regard ne s\'ouvre que sur un aperçu');
    db.tables.hq_sites.filter(function (x) { return x.status === 'apercu'; }).forEach(function (x) { x.data = Object.assign({}, x.data || {}, { critique: { v: CR.VERSION, version: x.version, note: 9, verdict: 'valide' } }); });
    const mk = async function (cle, nom) {
      const l = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:mir:' + cle, source: 'maps', name: nom, sector: 'climatisation', island: 'MQ', commune: 'Le Lamentin', email: cle + '@mir-mq.fr', email_source: 'site', status: 'a_contacter', score: 80, apercu_etat: 'publie' }))[0];
      const sp = Object.assign(VT.exemple('clim'), { nom: nom });
      DEMO.composer(sp, { compos: [] });
      const st = (await db.insert('hq_sites', { lead_id: l.id, slug: cle + '-1a2b', status: 'apercu', version: 1, spec: sp, url_apercu: 'https://novalemo-martinique.vercel.app/a/' + cle + '-1a2b/', published_at: new Date().toISOString(), data: {} }))[0];
      await db.update('hq_leads', { site_id: st.id }, { eq: { id: l.id } });
      return { l: l, s: st };
    };
    const m1 = await mk('miranda-un', 'Clim Miranda');
    const leSiteM = function (id) { return db.tables.hq_sites.find(function (x) { return x.id === id; }); };
    const passeM = async function () { await PU.ecrireEtat(db, { en_cours: null, a_publier: false }); dus(['critique']); return runtime.cycle({ db: db, agentId: 'critique', secondes: 200 }); };
    // le modèle refuse l'outil imposé (génération 5.5) : Miranda le lui demande en clair, une seule fois refusée (Miranda
    // juge sur Sonnet depuis le 9 nov. 2026)
    fakes.CLAUDE.refusOutil = true; fakes.CLAUDE.modeleRefus = require('../lib/config').MODELS.smart.id;
    fakes.MIRANDA.notes = [5];
    const heroDe = function (c) { return (c.blocs.find(function (b) { return b.rubrique === 'hero'; }) || {}).id; };
    const hero0 = heroDe(leSiteM(m1.s.id).spec.compo);
    await passeM();
    const s1 = leSiteM(m1.s.id);
    assert.ok(s1.data.critique.verdict === 'a_refaire' && s1.data.critique.note === 5 && s1.version === 2 && heroDe(s1.spec.compo) !== hero0 && s1.spec.compo.template === leSiteM(m1.s.id).spec.compo.template && (s1.spec.compo.eviter || []).indexOf(hero0) >= 0 && fakes.MIRANDA.derniers[0].images >= 6, 'Miranda refuse un 5 : le haut de page est remplacé, le site republié : ' + JSON.stringify(s1.data.critique.reprise));
    assert.ok(!CR.peutPartir(s1).ok && /5\/10, sous le seuil/.test(CR.peutPartir(s1).raison), '5/10, sous le seuil d\'envoi : il ne part pas');
    assert.ok(fakes.CLAUDE.refus === 1 && fakes.CLAUDE.enClair >= 1 && s1.data.critique.modele === require('../lib/config').MODELS.smart.id, 'outil imposé refusé par le modèle : demandé en clair, le jugement passe, et le refus n\'est payé qu\'une fois : ' + JSON.stringify(fakes.CLAUDE));
    const lucas = db.tables.hq_agents.find(function (a) { return a.id === 'livraison'; });
    assert.ok(lucas && Date.parse(lucas.next_run_at) <= Date.now() + 2 * 60000, 'reprise à publier : Lucas est réveillé, la chaîne ne dort pas');
    const jeton0 = process.env.HQ_VERCEL_TOKEN; process.env.HQ_VERCEL_TOKEN = 'test-vercel';
    const rM = await exT.rediger_emails({ emails: [{ lead_id: m1.l.id, objet: 'Le site de Clim Miranda', corps: 'Bonjour' }] });
    if (jeton0 === undefined) delete process.env.HQ_VERCEL_TOKEN; else process.env.HQ_VERCEL_TOKEN = jeton0;
    assert.ok(/Miranda/.test(JSON.stringify(rM)), 'Chloé ne peut pas écrire avec un aperçu non validé : ' + JSON.stringify(rM));
    fakes.MIRANDA.notes = [8.5];
    await passeM();
    assert.ok(leSiteM(m1.s.id).data.critique.verdict === 'valide' && leSiteM(m1.s.id).data.critique.version === 2 && CR.peutPartir(leSiteM(m1.s.id)).ok, 'reprise jugée 8,5 : validé, il peut partir');
    const m2 = await mk('miranda-deux', 'Froid Exigeant');
    // une seule reprise depuis le 9 nov. 2026 : deux fois sous le seuil, il est laissé
    fakes.MIRANDA.notes = [4, 4];
    await passeM(); await passeM();
    const s2 = leSiteM(m2.s.id);
    assert.ok(s2.data.critique.abandon && s2.data.critique.tours === 2 && !CR.peutPartir(s2).ok && /sous le seuil/.test(CR.peutPartir(s2).raison), 'deux fois sous le seuil d\'envoi : laissé, il ne part pas, Louis voit pourquoi');
    // la tour : la phase et les verdicts
    const tb = await PHs.tableau(db);
    assert.ok(tb.phase === 'envoi' && tb.sites.some(function (x) { return x.id === m1.s.id && x.critique && x.critique.verdict === 'valide'; }), 'la tour montre les verdicts de Miranda');
    // son regard en panne : rien ne part (jamais de sortie automatique), Louis est prévenu une fois après deux heures
    const m3 = await mk('miranda-trois', 'Clim Panne');
    fakes.MIRANDA.panne = true;
    for (let k = 0; k < 3; k++) { await passeM(); const g = leSiteM(m3.s.id).data.regard; if (g) g.attendre_jusqua = null; }
    const g3 = leSiteM(m3.s.id).data.regard;
    assert.ok(g3 && g3.echecs === 3 && !leSiteM(m3.s.id).data.critique && !CR.peutPartir(leSiteM(m3.s.id)).ok, 'regard en panne : la tentative est notée à part, le site attend');
    const sr = db.tables.hq_config.find(function (x) { return x.key === CR.CLE_REGARD; });
    assert.ok(sr && sr.value.echecs >= 3, 'la santé du regard compte ses échecs');
    sr.value.depuis = new Date(Date.now() - 3 * 3600000).toISOString();
    await passeM(); leSiteM(m3.s.id).data.regard.attendre_jusqua = null; await passeM();
    const alertes = db.tables.hq_messages.filter(function (m) { return m.from_id === 'critique' && /ne peux plus juger/.test(m.subject || ''); });
    assert.ok(alertes.length === 1 && !CR.peutPartir(leSiteM(m3.s.id)).ok, 'en panne depuis deux heures : Louis prévenu une seule fois, le site ne part toujours pas');
    // un site validé puis refait (recomposé, nouvelles photos) : sa dernière note vaut toujours (on refait pour mieux) et
    // il part ; prêt chez un prospect à écrire, Miranda ne le rejuge pas avant son premier email (regard en panne ou non)
    leSiteM(m3.s.id).data.regard.attendre_jusqua = new Date(Date.now() + 3600000).toISOString();
    leSiteM(m1.s.id).version = 3;
    await passeM();
    assert.ok(CR.peutPartir(leSiteM(m1.s.id)).ok && leSiteM(m1.s.id).data.critique.version === 2 && !(leSiteM(m1.s.id).data.regard && leSiteM(m1.s.id).data.regard.version === 3), 'nouvelle version : sa dernière note (8,5) la laisse partir, Miranda ne la retient pas pour la rejuger');
    fakes.MIRANDA.panne = false;
    leSiteM(m3.s.id).data.regard.attendre_jusqua = null;
    fakes.MIRANDA.notes = [9];
    await passeM();
    assert.ok(CR.peutPartir(leSiteM(m3.s.id)).ok && !leSiteM(m3.s.id).data.regard && leSiteM(m3.s.id).data.critique.verdict === 'valide' && leSiteM(m1.s.id).data.critique.version === 2, 'regard rétabli : le site qui attendait est jugé puis validé (le site prêt, lui, n\'a pas bougé)');
    assert.ok(db.tables.hq_config.find(function (x) { return x.key === CR.CLE_REGARD; }).value.echecs === 0, 'regard rétabli : la panne est close');
    // des captures illisibles (le défaut de Node 26) ne partent jamais au jugement : essai raté, la file avance
    const m4 = await mk('miranda-quatre', 'Clim Illisible');
    fakes.MIRANDA.illisible = true;
    const jug0 = fakes.MIRANDA.jugements;
    await passeM();
    const g4 = leSiteM(m4.s.id).data.regard;
    assert.ok(g4 && /illisibles/.test(g4.erreur || '') && fakes.MIRANDA.jugements === jug0 && !CR.peutPartir(leSiteM(m4.s.id)).ok, 'captures illisibles : rien envoyé au jugement, essai noté, le site attend : ' + JSON.stringify(g4));
    fakes.MIRANDA.illisible = false;
    leSiteM(m4.s.id).data.regard.attendre_jusqua = new Date(Date.now() + 3600000).toISOString();
    // un site déjà montré au prospect n'est jamais refait par Miranda ; depuis le 9 nov. 2026 il n'est même plus jugé
    // (seuls les aperçus qui vont partir par email le sont) : rien n'est dépensé, le site ne bouge pas
    const m5 = await mk('miranda-cinq', 'Clim Montrée');
    await db.update('hq_leads', { status: 'contacte' }, { eq: { id: m5.l.id } });
    fakes.MIRANDA.notes = [5];
    const v5 = leSiteM(m5.s.id).version, jug5 = fakes.MIRANDA.jugements;
    await passeM();
    assert.ok(!leSiteM(m5.s.id).data.critique && leSiteM(m5.s.id).version === v5 && fakes.MIRANDA.jugements === jug5, 'déjà montré : pas jugé, site inchangé, rien dépensé');
    // un prospect qu'on ne joindra plus (écarté, sans contact) : Miranda ne regarde pas son site, rien n'est dépensé
    const m6 = await mk('miranda-six', 'Clim Injoignable');
    await db.update('hq_leads', { status: 'sans_contact' }, { eq: { id: m6.l.id } });
    const jug6 = fakes.MIRANDA.jugements;
    await passeM();
    assert.ok(!leSiteM(m6.s.id).data.critique && !leSiteM(m6.s.id).data.regard && fakes.MIRANDA.jugements === jug6, 'injoignable : son site n\'est pas jugé');
    await db.update('hq_leads', { status: 'a_contacter' }, { eq: { id: m6.l.id } });
    fakes.MIRANDA.notes = [9];
    await passeM();
    assert.ok(CR.peutPartir(leSiteM(m6.s.id)).ok, 'de nouveau joignable : jugé et validé au passage suivant');
    // une publication en cours ne l'arrête plus : chaque page est vérifiée d'une simple requête ; celle qui n'est pas encore
    // republiée (ou pas encore en ligne) attend sans occuper le navigateur ni prendre la place d'une autre
    const m7 = await mk('miranda-sept', 'Clim A Jour');
    const m8 = await mk('miranda-huit', 'Clim Pas Republiee');
    const m9 = await mk('miranda-neuf', 'Clim Pas En Ligne');
    leSiteM(m8.s.id).version = 2;
    fakes.MIRANDA.pages[m7.s.url_apercu] = '<html><head><meta name="novalemo:version" content="1"></head></html>';
    fakes.MIRANDA.pages[m8.s.url_apercu] = '<html><head><meta name="novalemo:version" content="1"></head></html>';
    fakes.MIRANDA.pages[m9.s.url_apercu] = 404;
    await PU.ecrireEtat(db, { en_cours: { id: 'dpl_en_cours', le: new Date().toISOString(), sites: [] }, a_publier: true });
    const reg7 = fakes.MIRANDA.regards;
    fakes.MIRANDA.notes = [9];
    dus(['critique']);
    const c7 = await runtime.cycle({ db: db, agentId: 'critique', secondes: 200 });
    const r7 = c7.passages.map(function (p) { return p.resume; }).join(' | ');
    assert.ok(CR.peutPartir(leSiteM(m7.s.id)).ok && fakes.MIRANDA.regards === reg7 + 1, 'publication en cours : la page à jour est jugée quand même, un seul passage au navigateur : ' + r7);
    assert.ok(!leSiteM(m8.s.id).data.critique && /encore la version 1/.test(leSiteM(m8.s.id).data.regard.erreur) && !leSiteM(m8.s.id).data.regard.echecs, 'pas encore republiée : elle attend sa publication, sans compter comme un échec');
    assert.ok(!leSiteM(m9.s.id).data.critique && /pas encore en ligne/.test(leSiteM(m9.s.id).data.regard.erreur), 'pas encore en ligne : elle attend');
    await PU.ecrireEtat(db, { en_cours: null, a_publier: false });
    fakes.MIRANDA.pages = {};
    [m8, m9].forEach(function (m) { leSiteM(m.s.id).data.regard.attendre_jusqua = new Date(Date.now() + 3600000).toISOString(); });
    // ce qui attendait déjà dans la file passe les mêmes règles au moment de partir
    const ENVq = require('../lib/jobs/envoi');
    const fileq = async function (lead, adr) { return (await db.insert('hq_outbox', { lead_id: lead.id, company_id: 'novalemo', kind: 'prospection', status: 'pret', to_email: adr, subject: 'Votre site', body: 'Bonjour' }))[0]; };
    const ldq = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:file-devine', source: 'domaines', name: 'File Devine', island: 'MQ', email: 'contact@file-devine.fr', email_source: 'devine', phone: '+596696202020', status: 'brouillon', score: 70 }))[0];
    const oq1 = await fileq(ldq, 'contact@file-devine.fr');
    const rq1 = await ENVq.envoyerUn(db, oq1);
    assert.ok(!rq1.ok && db.tables.hq_outbox.find(function (o) { return o.id === oq1.id; }).status === 'annule' && db.tables.hq_leads.find(function (l) { return l.id === ldq.id; }).status === 'a_appeler', 'file : un premier email à une adresse devinée est annulé au départ, le prospect passe en appel');
    const oq2 = await fileq(m2.l, m2.l.email);
    const rq2 = await ENVq.envoyerUn(db, oq2);
    assert.ok(!rq2.ok && db.tables.hq_outbox.find(function (o) { return o.id === oq2.id; }).status === 'annule', 'file : un aperçu refusé par Miranda ne part jamais');
    const oq3 = await fileq(m4.l, m4.l.email);
    const rq3 = await ENVq.envoyerUn(db, oq3);
    assert.ok(!rq3.ok && rq3.attendre && db.tables.hq_outbox.find(function (o) { return o.id === oq3.id; }).status === 'pret', 'file : un aperçu pas encore jugé attend dans la file');
    db.tables.hq_outbox.filter(function (o) { return [oq1.id, oq2.id, oq3.id].indexOf(o.id) >= 0; }).forEach(function (o) { o.status = 'annule'; });
    delete process.env.CRON_SECRET;
    // G. une base de la version 10 : Jade cherche toutes les 90 minutes, les écartés « vrai site » jamais écrits sont
    // réaudités, et Léa reprend les aperçus des prospects à appeler qu'elle avait pris pour déjà montrés (pas les autres)
    const IM = require('../lib/sites/images');
    const db11 = DB.memory();
    await db11.insert('hq_config', [{ key: 'seed', value: { version: 10 } }, { key: 'budget', value: { jour_usd: 10, emails_jour: 50, apercus_jour: 20, places_jour: 25, envoi_auto: true } }], { returning: false });
    await db11.insert('hq_agents', { id: 'chasse_maps', company_id: 'novalemo', parent_id: 'emailing', name: 'Jade', title: 'x', tier: 'agent', kind: 'job', model: 'none', mission: 'x', charter: 'x', playbook: 'x', tools: [], cadence_min: 180, status: 'idle', seat: 1 }, { returning: false });
    const la = (await db11.insert('hq_leads', [
      { company_id: 'novalemo', dedupe: 'v11:appel', source: 'maps', name: 'Appel', island: 'MQ', status: 'a_appeler', phone: '+596696111111' },
      { company_id: 'novalemo', dedupe: 'v11:vu', source: 'maps', name: 'Vu', island: 'MQ', status: 'contacte', email: 'vu@v11-mq.fr' },
      { company_id: 'novalemo', dedupe: 'v11:ecarte', source: 'maps', name: 'Ecarte', island: 'MQ', status: 'ecarte', site_state: 'correct', score: 25, reason: 'Google Maps : plombier, site faible ; pas de mentions légales, a déjà un vrai site' },
      { company_id: 'novalemo', dedupe: 'v11:ecrit', source: 'maps', name: 'Ecrit', island: 'MQ', status: 'ecarte', site_state: 'correct', reason: 'a déjà un vrai site (correct)' }
    ]));
    await db11.insert('hq_outbox', { lead_id: la[3].id, company_id: 'novalemo', kind: 'prospection', status: 'envoye', to_email: 'ecrit@v11-mq.fr', subject: 'x', body: 'y' }, { returning: false });
    const sv = await db11.insert('hq_sites', [
      { lead_id: la[0].id, slug: 'appel-1a2b', status: 'apercu', version: 1, spec: { nom: 'Appel' }, data: { photos: { v: IM.VERSION, rien: 'déjà montré au prospect' } } },
      { lead_id: la[1].id, slug: 'vu-1a2b', status: 'apercu', version: 1, spec: { nom: 'Vu' }, data: { photos: { v: IM.VERSION, rien: 'déjà montré au prospect' } } }
    ]);
    await runtime.semer(db11);
    const ph11 = function (k) { return db11.tables.hq_sites.find(function (x) { return x.id === sv[k].id; }).data.photos; };
    const st11 = function (k) { return db11.tables.hq_leads.find(function (x) { return x.id === la[k].id; }).status; };
    assert.ok(ph11(0).v === 0 && !ph11(0).rien && ph11(1).rien === 'déjà montré au prospect' && ph11(1).v === IM.VERSION, 'version 11 : l\'aperçu du prospect à appeler est repris par Léa, celui déjà montré ne bouge pas');
    const re11 = db11.tables.hq_leads.find(function (x) { return x.id === la[2].id; });
    assert.ok(st11(2) === 'nouveau' && re11.score === 66 && re11.reason === 'Google Maps : plombier, site faible' && st11(3) === 'ecarte' && db11.tables.hq_agents.find(function (a) { return a.id === 'chasse_maps'; }).cadence_min === 90, 'version 11 : réaudit des écartés jamais écrits (repartis de leur note et de leur raison d\'origine), Jade toutes les 90 minutes : ' + JSON.stringify([re11.score, re11.reason]));
    console.log('Nouveau moteur OK : ' + ctl.variantes + ' variantes contrôlées (' + ctl.rendus + ' rendus), ' + TPL.TEMPLATES.length + ' templates, découpes posées et retirables, panneaux, compositions stables et toujours différentes entre voisins, choix du constructeur gardé, phase de test, priorité aux entreprises sans site, adresses devinées écartées, Miranda (regard, refus, reprise, validation, abandon, panne)');
  }
  // 33. LE PANNEAU DE L'APERÇU : la page porte sa clé, sans elle rien ne passe ; l'intérêt du prospect monte dans le CRM
  // sans toucher à son statut ; ses images et ses retouches arrivent chez Emma comme un message vérifié, qu'elle applique ;
  // « Je le prends » crée le lien Stripe (490 € ou 45 € par mois), le réutilise, et voit un paiement déjà fait ; paiement en
  // ligne pas prêt : son email, et Emma lui envoie le lien ; payé, plus de panneau de vente
  {
    const RT = require('../lib/sites/retours'), API = require('../api/apercu'), PU = require('../lib/sites/publication'), SP = require('../lib/sites/stripe'), VT = require('./vitrine');
    const jt0 = process.env.HQ_VERCEL_TOKEN, sk0 = process.env.HQ_STRIPE_KEY;
    process.env.HQ_VERCEL_TOKEN = 'test-vercel'; process.env.HQ_STRIPE_KEY = 'sk_live_simulation';
    const et0 = await PU.lireEtat(db);
    if (!et0.hote && !et0.hote_vercel) await PU.ecrireEtat(db, { hote: 'novalemo-martinique.vercel.app' });
    const lp = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:panneau', source: 'maps', name: 'Clim Panneau', sector: 'climatisation', island: 'MQ', commune: 'Le Robert', email: 'patron@clim-panneau.fr', email_source: 'site', status: 'contacte', score: 60, apercu_etat: 'publie' }))[0];
    const spP0 = Object.assign(VT.exemple('clim'), { nom: 'Clim Panneau' });
    require('../lib/jobs/demo').composer(spP0, { compos: [] });
    const sP = (await db.insert('hq_sites', { lead_id: lp.id, slug: 'clim-panneau-9z8y', status: 'apercu', version: 1, spec: spP0, url_apercu: 'https://novalemo-martinique.vercel.app/a/clim-panneau-9z8y/', published_at: new Date().toISOString(), data: {} }))[0];
    await db.update('hq_leads', { site_id: sP.id }, { eq: { id: lp.id } });
    const relP = (await db.insert('hq_outbox', { lead_id: lp.id, to_email: 'patron@clim-panneau.fr', subject: 'Re: x', body: 'y\nSTOP', status: 'pret', kind: 'relance', step: 2 }))[0];
    const leSiteP = function () { return db.tables.hq_sites.find(function (x) { return x.id === sP.id; }); };
    const leLeadP = function () { return db.tables.hq_leads.find(function (x) { return x.id === lp.id; }); };
    // A. la page : le panneau et sa clé tant que ce n'est pas payé ; payé, seulement « commandé »
    const page = function (st) { return PU.rendreSite(Object.assign({}, leSiteP(), { status: st }), 'apercu', { contactNovalemo: 'louis@novalemo-mq.fr' }).textes[0].data.toString('utf8'); };
    const hA = page('apercu'), hC = page('commande'), hP = page('paye');
    const cle = RT.jeton(sP.slug);
    assert.ok(/data-apercu/.test(hA) && hA.indexOf('data-cle="' + cle + '"') >= 0 && hA.indexOf('data-api="' + RT.api() + '"') >= 0 && /Je le prends/.test(hA) && /490\s€/.test(hA) && /45\s€/.test(hA) && /data-ap-depot/.test(hA) && /data-cle=/.test(hC), 'l\'aperçu porte le panneau (retouches, dépôt des images, deux façons de payer) et sa clé');
    assert.ok(!/data-apercu/.test(hP) && !/data-ap-dlg/.test(hP) && /Votre site est commandé/.test(hP), 'payé : plus de panneau de vente');
    const scriptsA = (hA.match(/<script>([\s\S]*?)<\/script>/g) || []).map(function (x) { return x.replace(/^<script\b[^>]*>|<\/script>$/g, ''); });
    assert.ok(scriptsA.length && scriptsA.join('').indexOf('data-ap-dlg') >= 0 && scriptsA.every(function (c) { try { new (require('vm').Script)(c); return true; } catch (e) { return false; } }), 'le script du panneau est dans la page, et il se lit');
    assert.ok(!RT.jetonOk(sP.slug, RT.jeton('autre-site-1a2b')) && RT.jetonOk(sP.slug, cle), 'une clé par aperçu');
    // B. la porte : CORS, clé exigée, rien d'autre que POST
    const appel = async function (methode, corps) {
      const res = { statusCode: 0, h: {}, setHeader: function (k, v) { this.h[k.toLowerCase()] = v; }, end: function (x) { this.corps = x ? JSON.parse(x) : null; } };
      await API({ method: methode, headers: {}, body: corps === undefined ? undefined : JSON.stringify(corps) }, res);
      return res;
    };
    const pre = await appel('OPTIONS');
    assert.ok(pre.statusCode === 204 && pre.h['access-control-allow-origin'] === '*' && /POST/.test(pre.h['access-control-allow-methods']) && /content-type/.test(pre.h['access-control-allow-headers']), 'la porte s\'ouvre aux aperçus (CORS, sans cookie)');
    const sansCle = await appel('POST', { site: sP.slug, cle: 'A'.repeat(24), action: 'vu', quoi: 'retouches' });
    const autreSite = await appel('POST', { site: 'autre-site-1a2b', cle: cle, action: 'vu', quoi: 'retouches' });
    const inconnue = await appel('POST', { site: sP.slug, cle: cle, action: 'supprimer' });
    assert.ok(sansCle.statusCode === 403 && autreSite.statusCode === 403 && inconnue.statusCode === 400 && (await appel('GET')).statusCode === 405 && sansCle.h['access-control-allow-origin'] === '*', 'sans la clé de CET aperçu, rien ne passe');
    // C. son intérêt : ouvrir le panneau, regarder le paiement, choisir ; le statut ne bouge pas, Louis est prévenu une fois
    const v1 = await appel('POST', { site: sP.slug, cle: cle, action: 'vu', quoi: 'retouches' });
    assert.ok(v1.statusCode === 200 && leLeadP().data.interet.niveau === 1 && leLeadP().score >= 80 && leLeadP().status === 'contacte', 'il ouvre le panneau : intérêt noté, score monté, statut inchangé (les relances continuent)');
    await appel('POST', { site: sP.slug, cle: cle, action: 'vu', quoi: 'commande' });
    await appel('POST', { site: sP.slug, cle: cle, action: 'vu', quoi: 'commande' });
    await appel('POST', { site: sP.slug, cle: cle, action: 'vu', quoi: 'formule', paiement: 'mensuel' });
    const notesP = db.tables.hq_messages.filter(function (m) { return m.to_id === 'louis' && /Clim Panneau regarde le paiement/.test(m.subject || ''); });
    assert.ok(leLeadP().data.interet.niveau === 3 && leLeadP().data.interet.paiement === 'mensuel' && leLeadP().data.interet.fois === 4 && leLeadP().score >= 95 && notesP.length === 1 && leLeadP().status === 'contacte', 'il regarde le paiement puis choisit : la fiche le montre, Louis est prévenu une fois : ' + JSON.stringify(leLeadP().data.interet));
    const wS = (await world.liste('sites', { limite: 200 })).rows.find(function (x) { return x.id === sP.id; });
    assert.ok(wS && wS.lead && wS.lead.interet && wS.lead.interet.niveau === 3 && wS.template && !wS.lead.data, 'la tour voit l\'intérêt et le template, rien d\'autre de sa fiche : ' + JSON.stringify(wS && wS.lead));
    // D. ses images, une par une, puis ses retouches : un message vérifié dans la boîte d'Emma, les images rattachées
    const img = function (k, nom) { return appel('POST', { site: sP.slug, cle: cle, action: 'image', type: 'image/jpeg', donnees: fakes.jpeg(1600, 1000, 40 + k).toString('base64'), nom: nom }); };
    const i1 = await img(1, 'atelier.jpg'), i2 = await img(2, 'logo clim.jpg'), i1b = await img(1, 'atelier.jpg');
    const gif = await appel('POST', { site: sP.slug, cle: cle, action: 'image', type: 'image/gif', donnees: fakes.jpeg(100, 100, 3).toString('base64'), nom: 'x.gif' });
    const vide = await appel('POST', { site: sP.slug, cle: cle, action: 'image', type: 'image/jpeg', donnees: 'AAAA', nom: 'x.jpg' });
    assert.ok(i1.corps.id && i2.corps.id && i1b.corps.id === i1.corps.id && gif.statusCode === 400 && vide.statusCode === 400 && db.tables.hq_fichiers.filter(function (f) { return f.site_id === sP.id; }).length === 2, 'images reçues une à une, la même deux fois comptée une fois, format inconnu ou image vide refusés');
    const sansMail = await appel('POST', { site: sP.slug, cle: cle, action: 'retouches', elements: [{ zone: 'haut', nom: 'Haut de page', demande: 'Mettre ma photo' }] });
    const rien = await appel('POST', { site: sP.slug, cle: cle, action: 'retouches', email: 'patron@clim-panneau.fr' });
    assert.ok(sansMail.statusCode === 400 && /email/.test(sansMail.corps.erreur) && rien.statusCode === 400, 'sans email, ou sans rien à changer, rien ne part');
    const ret = await appel('POST', { site: sP.slug, cle: cle, action: 'retouches', elements: [{ zone: 'haut', nom: 'Haut de page', demande: 'Mettre ma photo d\'atelier en grand' }, { zone: 'contact', nom: 'Contact', demande: 'Ajouter le samedi matin aux horaires' }, { zone: 'pirate', nom: 'X', demande: 'y' }], message: 'Merci pour le site', email: 'Patron@Clim-Panneau.fr', tel: '0696 11 22 33', images: [i1.corps.id, i2.corps.id, 999999], logos: [i2.corps.id] });
    const ibP = db.tables.hq_inbox.filter(function (x) { return x.lead_id === lp.id && x.data && x.data.canal === 'apercu'; }).pop();
    const fP = db.tables.hq_fichiers.filter(function (f) { return f.site_id === sP.id; });
    assert.ok(ret.statusCode === 200 && ret.corps.ok && ibP && ibP.status === 'nouveau' && ibP.kind === 'reponse' && ibP.data.confiance === 'apercu' && ibP.from_email === 'patron@clim-panneau.fr' && ibP.data.elements.length === 2 && /Haut de page : Mettre ma photo d'atelier en grand/.test(ibP.body) && /Contact : Ajouter le samedi matin/.test(ibP.body) && /Merci pour le site/.test(ibP.body) && /0696112233/.test(ibP.body), 'retouches reçues : partie par partie, son message et son téléphone : ' + (ibP && ibP.body));
    assert.ok(fP.every(function (f) { return f.inbox_id === ibP.id; }) && fP.find(function (f) { return f.id === i2.corps.id; }).role === 'logo' && fP.find(function (f) { return f.id === i1.corps.id; }).role === 'photo' && ibP.data.images.length === 2, 'ses images rattachées à sa demande, son logo marqué comme tel (une image d\'ailleurs ignorée)');
    assert.ok(leLeadP().status === 'repondu' && db.tables.hq_outbox.find(function (o) { return o.id === relP.id; }).status === 'annule' && db.tables.hq_messages.some(function (m) { return m.to_id === 'louis' && /Retouches demandées sur l'aperçu : Clim Panneau/.test(m.subject || ''); }), 'il a répondu : plus de relance, Louis voit la demande (Emma s\'en occupe)');
    // E. Emma le voit vérifié, avec ses images, et applique tout d'un coup
    db.tables.hq_inbox.find(function (x) { return x.id === ibP.id; }).status = 'test-panneau';
    const vP = (await exE().lister_reponses({ statut: 'test-panneau' })).find(function (x) { return x.id === ibP.id; });
    assert.ok(vP && vP.canal === 'apercu' && vP.expediteur_verifie === true && vP.son_site_novalemo.images_recues_non_utilisees === 2, 'Emma voit une demande vérifiée, venue du panneau, avec deux images : ' + JSON.stringify(vP && { canal: vP.canal, v: vP.expediteur_verifie, im: vP.son_site_novalemo && vP.son_site_novalemo.images_recues_non_utilisees }));
    const mP = await exE().modifier_site({ reponse_id: ibP.id, demande: ibP.body, images: 'toutes' });
    const spP = leSiteP().spec;
    assert.ok(/site modifié/.test(mP) && spP.logo && spP.logo.fichier_id === i2.corps.id && spP.photos[0].fichier_id === i1.corps.id && db.tables.hq_fichiers.filter(function (f) { return f.site_id === sP.id; }).every(function (f) { return f.utilise; }), 'Emma applique : son logo et sa photo posés sur le site : ' + mP);
    // F. « Je le prends », paiement en ligne pas prêt (clé de test) : il laisse son email, Emma lui enverra le lien
    process.env.HQ_STRIPE_KEY = 'sk_test_essai';
    const nL0 = fakes.STRIPE.liens.length;
    const att = await appel('POST', { site: sP.slug, cle: cle, action: 'commande', paiement: 'mensuel' });
    const rap = await appel('POST', { site: sP.slug, cle: cle, action: 'rappel', paiement: 'mensuel', email: 'patron@clim-panneau.fr' });
    const ibR = db.tables.hq_inbox.filter(function (x) { return x.lead_id === lp.id && /^Je veux ce site/.test(x.subject || ''); }).pop();
    assert.ok(att.corps.attente && !att.corps.url && fakes.STRIPE.liens.length === nL0 && leSiteP().status === 'apercu' && rap.corps.ok && ibR && ibR.intent === 'interesse' && ibR.data.confiance === 'apercu' && /45 € par mois/.test(ibR.body) && leLeadP().status === 'interesse', 'paiement pas prêt : rien de créé, sa demande arrive chez Emma avec la formule choisie');
    db.tables.hq_inbox.find(function (x) { return x.id === ibR.id; }).status = 'traite';
    // G. paiement prêt : le lien Stripe est créé (490 € en une fois, 45 € par mois), réutilisé, et posé sur son site
    process.env.HQ_STRIPE_KEY = 'sk_live_simulation';
    const c1 = await appel('POST', { site: sP.slug, cle: cle, action: 'commande', paiement: 'une_fois' });
    const c2 = await appel('POST', { site: sP.slug, cle: cle, action: 'commande', paiement: 'une_fois' });
    const c3 = await appel('POST', { site: sP.slug, cle: cle, action: 'commande', paiement: 'mensuel' });
    const lk1 = fakes.STRIPE.liens.find(function (x) { return x.url === c1.corps.url; }), lk3 = fakes.STRIPE.liens.find(function (x) { return x.url === c3.corps.url; });
    assert.ok(c1.corps.url && c2.corps.url === c1.corps.url && lk1 && lk3 && lk1 !== lk3 && fakes.STRIPE.liens.length === nL0 + 2 && lk1.montant === 49000 && !lk1.mensuel && lk3.mensuel && lk3.montant === 4500 && lk1.params['metadata[site_id]'] === String(sP.id), 'deux liens au plus, aux prix de la grille, réutilisés : ' + JSON.stringify([c1.corps, c2.corps, c3.corps]));
    const stP = leSiteP();
    assert.ok(stP.status === 'commande' && stP.formule === 'essentiel' && Number(stP.montant_eur) === 490 && stP.stripe.url === c1.corps.url && stP.stripe.url_mois === c3.corps.url && SP.liens(stP.stripe).filter(function (x) { return x.origine === 'apercu'; }).length === 2, 'la commande est posée sur son site : Lucas relèvera le paiement comme pour un lien d\'Emma');
    fakes.payer(lk1.id);
    const c4 = await appel('POST', { site: sP.slug, cle: cle, action: 'commande', paiement: 'mensuel' });
    assert.ok(c4.corps.deja && !c4.corps.url && fakes.STRIPE.liens.length === nL0 + 2, 'déjà payé : jamais un second lien');
    // H. une page restée ouverte après le paiement : sa demande n'est plus vérifiée (rien ne touche au site payé sans son adresse)
    leSiteP().status = 'paye';
    const apres = await appel('POST', { site: sP.slug, cle: cle, action: 'retouches', elements: [{ zone: 'contact', nom: 'Contact', demande: 'Changer le numéro' }], email: 'autre@exemple.fr' });
    const ibA = db.tables.hq_inbox.filter(function (x) { return x.lead_id === lp.id && x.data && x.data.canal === 'apercu'; }).pop();
    const vu2 = await appel('POST', { site: sP.slug, cle: cle, action: 'vu', quoi: 'commande' });
    assert.ok(apres.corps.ok && ibA.data.confiance === 'douteux' && vu2.corps.ok && leLeadP().data.interet.fois === 4, 'payé : la demande arrive, non vérifiée ; l\'intérêt ne compte plus');
    db.tables.hq_inbox.find(function (x) { return x.id === ibA.id; }).status = 'traite';
    delete fakes.STRIPE.payes[lk1.id];
    leSiteP().status = 'annule';
    process.env.HQ_STRIPE_KEY = sk0;
    if (jt0 === undefined) delete process.env.HQ_VERCEL_TOKEN; else process.env.HQ_VERCEL_TOKEN = jt0;
    console.log('Panneau de l\'aperçu OK : clé par aperçu, porte CORS, intérêt dans le CRM (statut gardé, Louis prévenu une fois), images une à une, retouches partie par partie chez Emma (vérifiées, appliquées d\'un coup), paiement 490 € ou 45 € par mois (lien créé, réutilisé, déjà payé), paiement pas prêt, page payée');
  }
  // 34. LES VOISINS LUS EN BASE : Iris et Noé composent chaque aperçu d'après ceux de sa famille et de sa commune rangés en
  // base ; leur template doit s'y lire, sinon cinq climaticiens du Lamentin auraient le même site
  {
    const DEMO = require('../lib/jobs/demo'), VT = require('./vitrine');
    const dbV = DB.memory();
    const vus = [];
    for (let k = 0; k < 6; k++) {
      const sp = Object.assign(VT.exemple('clim'), { nom: 'Clim Voisine ' + k });
      const vs = await DEMO.voisins(dbV, sp, null);
      DEMO.composer(sp, vs);
      vus.push(sp.compo.template);
      await dbV.insert('hq_sites', { lead_id: null, slug: 'clim-voisine-' + k, status: 'apercu', version: 1, spec: sp, data: {} });
    }
    assert.ok(new Set(vus).size === vus.length && vus.every(function (t) { return require('../lib/sites/templates').PAR_ID[t].familles.indexOf('atelier') >= 0; }), 'six voisins lus en base : six templates différents, tous faits pour leur métier : ' + vus.join(', '));
    console.log('Voisins OK : ' + vus.join(', '));
  }
  // 35. L'AUDIT DES APERÇUS (nov. 2026) : un grand titre écrit pour le premier écran (le métier et la commune en sur-titre,
  // plus jamais la commune en lettres géantes), posé par Iris sur les fiches d'avant ; une photo en haut de page dès qu'il
  // y en a une ; le haut de page en tuiles qui remplace la section services ; plus d'information répétée ; les listes
  // rendues en texte JSON relues ; les reprises de Miranda rouvertes quand le moteur change ; les prospects à appeler
  // traités comme pas encore montrés ; deux voisins du même métier qui gardaient le même template
  {
    const A = require('../lib/sites/atelier'), RD = require('../lib/sites/rendu'), CO = require('../lib/sites/composition'), BR = require('../lib/sites/rubriques'), TPL = require('../lib/sites/templates'), CR = require('../lib/jobs/critique'), CL = require('../lib/claude'), DIR = require('../lib/jobs/direction'), PU = require('../lib/sites/publication'), DEMO = require('../lib/jobs/demo');
    const VT = require('./vitrine');
    const vis = function (html) { return html.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, ''); };
    const section = function (html, id) { return (html.match(new RegExp('<(section|footer)[^>]*class="r r-' + id.replace('.', '-') + '\\b[\\s\\S]*?</\\1>')) || [''])[0]; };
    const rendreAvec = function (sp, tpl) { const cx = RD.contexte({ slug: 'audit', spec: sp }, { mode: 'apercu' }).ctx; const k = CO.composer(sp, cx, tpl ? { choix: { template: tpl } } : {}); return { k: k, html: RD.rendre({ slug: 'audit', spec: sp }, { mode: 'apercu', compo: k }).files[0].data }; };
    // A. le titre : concret et court, ni formule creuse, ni chiffre, ni le nom, ni la commune
    assert.strictEqual(A.titreDe('votre clim posée et entretenue.', { nom: 'Clim Pro', commune: 'Le Lamentin' }), 'Votre clim posée et entretenue', 'un bon titre passe (majuscule, sans point final)');
    ['L\'excellence à votre service !', 'Clim Pro, la clim qui dure', 'Le froid frais du Lamentin', 'Dépannage 24h/24 et 7j/7', 'Clim', 'Une climatisation posée proprement et entretenue chaque année chez vous'].forEach(function (t) { assert.strictEqual(A.titreDe(t, { nom: 'Clim Pro', commune: 'Le Lamentin' }), '', 'titre refusé : ' + t); });
    // B. le premier écran : le titre en grand, le métier et la commune en sur-titre dans le même h1 ; sans titre, le h1
    // garde le métier et la commune, à taille de titre (plus jamais en lettres géantes)
    const ex = Object.assign(VT.exemple('clim'), { titre: 'Votre clim posée et entretenue' });
    const avecT = rendreAvec(ex, 'basalte');
    const h1 = (vis(avecT.html).match(/<h1\b[\s\S]*?<\/h1>/) || [''])[0];
    const sur = ((h1.match(/<span class="x-sur x-h1s">([^<]*)<\/span>/) || [])[1] || '').trim();
    assert.ok(sur && /Lamentin/.test(sur) && /x-h1t/.test(h1) && /posée/.test(h1.split('x-h1t')[1] || '') && !/Votre clim/.test(sur), 'h1 : « ' + sur + ' » en sur-titre, puis le grand titre');
    const sansT = rendreAvec(Object.assign(VT.exemple('clim'), { titre: '' }), 'basalte');
    const h1Sans = (vis(sansT.html).match(/<h1\b[\s\S]*?<\/h1>/) || [''])[0];
    assert.ok(h1Sans && !/x-h1s/.test(h1Sans) && /Lamentin/.test(h1Sans), 'sans titre : le h1 du métier et de la commune, comme avant : ' + h1Sans.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    assert.ok(!Object.keys(BR.VARIANTES).some(function (id) { const v = BR.VARIANTES[id]; return v.x && /\.k3\(/.test(String(v.html || v.rendre || '')); }) && !/\bh\.k3\(/.test(require('fs').readFileSync(require.resolve('../lib/sites/rubriques/x-kit'), 'utf8')), 'plus aucun titre en taille géante dans les sections des templates');
    // C. une photo d'ambiance, de présentation ou de service monte en haut de page quand il n'y a pas de photo de haut de page
    const mer = VT.exemple('mer');
    const seule = function (role) { return Object.assign({}, mer, { photos: mer.photos.filter(function (p) { return p.role === role; }).slice(0, 1) }); };
    ['bandeau', 'apropos', 'service'].forEach(function (role) { const a = RD.repartir(seule(role)); assert.ok(a.hero && a.hero.role === role, 'la photo « ' + role + ' » monte en haut de page'); });
    const kB = rendreAvec(seule('bandeau'), 'pitons').k;
    assert.strictEqual(BR.VARIANTES[kB.blocs.find(function (b) { return b.rubrique === 'hero'; }).id].photo, 'oui', 'une seule photo d\'ambiance : le template ouvre sur elle');
    // D. le haut de page en tuiles de services remplace la section services ; son ancre reste, le menu y mène
    const nue = Object.assign(VT.exemple('clim'), { photos: [], photo_ids: [], titre: 'Votre clim posée et entretenue' });
    const tuiles = TPL.TEMPLATES.map(function (t) { return { t: t.id, r: rendreAvec(nue, t.id) }; }).filter(function (x) { return x.r.k.blocs.some(function (b) { return b.id === 'hero.x-tuiles'; }); });
    assert.ok(tuiles.length >= 1, 'au moins un template ouvre sur les tuiles de services sans photo');
    tuiles.forEach(function (x) {
      assert.ok(!x.r.k.blocs.some(function (b) { return b.rubrique === 'services'; }) && (x.r.html.match(/id="services"/g) || []).length === 1 && /href="[^"]*#services"/.test(x.r.html), x.t + ' : les tuiles tiennent lieu de services (une seule ancre, le menu y mène)');
    });
    // E. plus d'information répétée : le pied en colonnes ne redit ni le numéro ni les horaires (le contact les a), la
    // fiche des engagements ne redit ni les horaires ni les services
    const piedC = section(avecT.html, 'pied.x-colonnes'), fiche = section(avecT.html, 'apropos.x-faits');
    assert.ok(piedC && !/0596 50 10 20|0696 11 22 33|tel:|wa\.me|Horaires|07:30|7 h 30/i.test(piedC), 'pied en colonnes : ni numéro, ni WhatsApp, ni horaires');
    assert.ok(fiche && !/Horaires|07:30|7 h 30/i.test(fiche) && ex.services.every(function (s) { return fiche.indexOf(s.titre) < 0; }), 'fiche des engagements : ni horaires ni services répétés');
    const lienServices = (avecT.html.match(/<section class="r r-services-x-liste[\s\S]*?<\/section>/) || [''])[0];
    assert.ok(!/>Appeler</.test(lienServices), 'pas d\'« Appeler » répété sous chaque service');
    // F. les listes rendues en texte JSON par un modèle à qui l'outil est demandé en clair sont relues selon le schéma
    const sch = CR.OUTIL.input_schema;
    const lu = CL.relire({ note: 6, problemes: '[{"zone":"haut de page","gravite":"bloquant","constat":"Vide."}]', actions: '["changer_rubriques"]', resume: '[pas une liste]' }, sch);
    assert.ok(Array.isArray(lu.problemes) && lu.problemes[0].zone === 'haut de page' && Array.isArray(lu.actions) && lu.resume === '[pas une liste]', 'relecture selon le schéma : listes rendues, textes intacts');
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    const leSite = function (id) { return db.tables.hq_sites.find(function (x) { return x.id === id; }); };
    const passe = async function () { await PU.ecrireEtat(db, { en_cours: null, a_publier: false }); dus(['critique']); return runtime.cycle({ db: db, agentId: 'critique', secondes: 200 }); };
    const mkA = async function (cle, nom, statut, data) {
      const l = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:audit:' + cle, source: 'maps', name: nom, sector: 'climatisation', island: 'MQ', commune: 'Le Lamentin', email: cle + '@audit-mq.fr', email_source: 'site', phone: '+596696303030', status: statut || 'a_contacter', score: 80, apercu_etat: 'publie' }))[0];
      const sp = Object.assign(VT.exemple('clim'), { nom: nom, titre: 'Votre clim posée et entretenue' });
      DEMO.composer(sp, { compos: [] });
      const st = (await db.insert('hq_sites', { lead_id: l.id, slug: cle + '-1a2b', status: 'apercu', version: 1, spec: sp, url_apercu: 'https://novalemo-martinique.vercel.app/a/' + cle + '-1a2b/', published_at: new Date().toISOString(), data: data || {} }))[0];
      await db.update('hq_leads', { site_id: st.id }, { eq: { id: l.id } });
      return st;
    };
    // (depuis le 9 nov. 2026, seuls les aperçus qui vont partir par email sont jugés : un prospect à contacter, sous le seuil)
    const sJ = await mkA('audit-json', 'Clim Liste Texte', 'a_contacter');
    const hero0 = sJ.spec.compo.blocs.find(function (b) { return b.rubrique === 'hero'; }).id;
    fakes.MIRANDA.enTexte = true;
    fakes.MIRANDA.notes = [5];
    await passe();
    fakes.MIRANDA.enTexte = false;
    const cJ = leSite(sJ.id).data.critique;
    assert.ok(cJ && cJ.verdict === 'a_refaire' && cJ.problemes.length === 1 && cJ.problemes[0].zone === 'haut de page' && cJ.actions.indexOf('changer_rubriques') >= 0 && cJ.points_forts.length === 0, 'Miranda en texte JSON : ses problèmes sont lus (avant : une liste vide) : ' + JSON.stringify(cJ && cJ.problemes));
    assert.ok(leSite(sJ.id).version === 2 && (leSite(sJ.id).spec.compo.eviter || []).indexOf(hero0) >= 0, 'et la reprise vise la section qu\'elle a citée');
    // G. un site abandonné par l'ancienne Miranda : le moteur a changé, elle le rejuge avec de nouvelles reprises
    const sV = await mkA('audit-ancien', 'Clim Ancien Refus', 'a_contacter', { critique: { v: CR.VERSION - 1, version: 1, note: 5, verdict: 'a_refaire', tours: 3, abandon: true, resume: 'Le premier écran ne repose que sur la commune en lettres énormes.' } });
    assert.ok(!CR.peutPartir(leSite(sV.id)).ok, 'refusé par l\'ancienne Miranda : il attend son nouveau jugement');
    fakes.MIRANDA.notes = [5];
    await passe();
    const cV = leSite(sV.id).data.critique;
    assert.ok(cV.v === CR.VERSION && cV.tours === 1 && !cV.abandon && leSite(sV.id).version === 2, 'nouveau moteur : les reprises repartent de zéro (une reprise faite, pas d\'abandon) : ' + JSON.stringify({ v: cV.v, tours: cV.tours, abandon: cV.abandon }));
    fakes.MIRANDA.notes = [9];
    await passe();
    assert.ok(CR.peutPartir(leSite(sV.id)).ok, 'rejugé 9 : il peut partir');
    // un site dont la composition date de l'ancien moteur : Miranda attend qu'Iris l'ait recomposé (sinon elle jugerait
    // l'ancien rendu)
    const sA = await mkA('audit-attend-iris', 'Clim Ancien Moteur', 'a_contacter');
    sA.spec.compo.v = CO.VERSION_TPL - 1;
    leSite(sA.id).spec = Object.assign({}, leSite(sA.id).spec, { compo: Object.assign({}, leSite(sA.id).spec.compo, { v: CO.VERSION_TPL - 1 }) });
    const jugA = fakes.MIRANDA.jugements;
    const cA = await passe();
    assert.ok(fakes.MIRANDA.jugements === jugA && !leSite(sA.id).data.critique && /Iris/.test(cA.passages.map(function (p) { return p.resume; }).join(' ')), 'ancien moteur : Miranda attend Iris : ' + cA.passages.map(function (p) { return p.resume; }).join(' | '));
    leSite(sA.id).status = 'annule';
    delete process.env.CRON_SECRET;
    // H. Iris : le grand titre posé sur les fiches d'avant (pas sur un aperçu déjà montré), les prospects à appeler
    // relus comme pas encore montrés, et deux climaticiens voisins qui gardaient le même template
    const dbI = DB.memory();
    const mkI = async function (nom, statut, compo) {
      const l = (await dbI.insert('hq_leads', { company_id: 'novalemo', dedupe: 'iris:' + nom, source: 'maps', name: nom, sector: 'climatisation', island: 'MQ', commune: 'Le Lamentin', phone: '+596696404040', status: statut, score: 70 }))[0];
      const sp = Object.assign(VT.exemple('clim'), { nom: nom });
      delete sp.titre;
      const cx = RD.contexte({ slug: 'iris', spec: sp }, { mode: 'apercu' }).ctx;
      sp.compo = Object.assign(CO.composer(sp, cx, { choix: { template: 'basalte' } }), { v: CO.VERSION_TPL - 1 }, compo || {});
      return (await dbI.insert('hq_sites', { lead_id: l.id, slug: 'iris-' + l.id, status: 'apercu', version: 1, spec: sp, data: {} }))[0];
    };
    const i1 = await mkI('Clim Iris Un', 'a_appeler'), i2 = await mkI('Clim Iris Deux', 'a_appeler', { eviter: ['hero.x-fiche', 'tpl:galion'] }), i3 = await mkI('Clim Iris Vue', 'contacte');
    const titres0 = fakes.CLAUDE.titres || 0;
    const rI = await DIR.run({ db: dbI });
    const siteI = function (s) { return dbI.tables.hq_sites.find(function (x) { return x.id === s.id; }); };
    assert.ok(siteI(i1).spec.titre === 'Votre clim posée et entretenue' && siteI(i2).spec.titre === 'Votre clim posée et entretenue' && !('titre' in siteI(i3).spec) && fakes.CLAUDE.titres === titres0 + 2 && rI.cout > 0 && rI.modele === 'fast', 'Iris pose le grand titre sur les aperçus pas encore montrés (prospects à appeler compris), pas sur celui déjà montré, et compte ce qu\'il coûte : ' + rI.resume);
    assert.ok(siteI(i1).spec.compo.v === CO.VERSION_TPL && siteI(i1).spec.compo.template === 'basalte' && siteI(i2).spec.compo.template !== 'basalte' && !siteI(i2).spec.compo.eviter && siteI(i1).version === 2 && siteI(i2).version === 2, 'deux climaticiens voisins sur le même template : le plus ancien le garde, l\'autre en change, et ses sections écartées sur l\'ancien rendu ont leur chance : ' + siteI(i2).spec.compo.template);
    const hI = vis(RD.rendre({ slug: 'iris', spec: siteI(i1).spec }, { mode: 'apercu' }).files[0].data);
    const h1I = (hI.match(/<h1\b[\s\S]*?<\/h1>/) || [''])[0];
    assert.ok(/x-h1t/.test(h1I) && /posée et entretenue/.test(h1I.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')), 'le titre posé par Iris est au premier écran');
    const rI2 = await DIR.run({ db: dbI });
    assert.ok(/Rien à relire/.test(rI2.resume) && fakes.CLAUDE.titres === titres0 + 2, 'relu une fois : rien ne se refait au passage suivant (un seul essai de titre par fiche)');
    // I. un outil de fin qui est la réponse (la fiche de Gaspard, le verdict de Vera) : oublié, il est redemandé une fois ;
    // coupé par la longueur, le tour est refait avec plus de place ; un agent ordinaire (terminer) n'est jamais relancé
    const OUTIL_ESSAI = { name: 'fiche_essai', description: 'La fiche.', input_schema: { type: 'object', properties: { sujets: { type: 'array', items: { type: 'string' } } } } };
    const essai = async function (mode, stop) { fakes.CLAUDE.modeEssai = mode; fakes.CLAUDE.essais = 0; const r = await CL.converse({ tier: 'fast', system: 'Essai', messages: [{ role: 'user', content: 'Fais la fiche.' }], tools: [OUTIL_ESSAI], executors: {}, stopTool: stop || 'fiche_essai', maxSteps: 4, maxTokens: 3000 }); return { r: r, appels: fakes.CLAUDE.essais }; };
    const eT = await essai('texte'), eL = await essai('long'), eM = await essai('muet'), eR = await essai('muet', 'terminer');
    assert.ok(eT.r.fin && Array.isArray(eT.r.fin.sujets) && eT.r.fin.sujets.length === 2 && eT.appels === 2 && eT.r.log.some(function (x) { return x.t === 'relance'; }), 'fini sans l\'outil : redemandé une fois, la fiche arrive (liste relue) : ' + JSON.stringify(eT.r.fin));
    assert.ok(eL.r.fin && eL.r.fin.sujets.length === 2 && eL.appels === 2, 'coupé par la longueur : refait une fois avec plus de place');
    assert.ok(!eM.r.fin && eM.appels === 2 && !eR.r.fin && eR.appels === 1, 'toujours rien : on s\'arrête après une relance ; un agent ordinaire n\'est pas relancé');
    fakes.CLAUDE.modeEssai = null;
    // J. la file : un email rédigé avec l'ancienne offre (590 €, 49 € par mois) ne part jamais, le prospect se réécrit
    const ENVa = require('../lib/jobs/envoi');
    const lp = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:audit:prix', source: 'maps', name: 'Ancien Prix', island: 'MQ', email: 'ancien@prix-mq.fr', email_source: 'site', status: 'brouillon', score: 70 }))[0];
    const op = (await db.insert('hq_outbox', { lead_id: lp.id, company_id: 'novalemo', kind: 'prospection', status: 'pret', to_email: 'ancien@prix-mq.fr', subject: 'Le site de Ancien Prix', body: 'Prix : 590 € en une fois, ou 49 € par mois.\n\nRépondez STOP pour ne plus recevoir de message.' }))[0];
    const rp = await ENVa.envoyerUn(db, op);
    assert.ok(!rp.ok && db.tables.hq_outbox.find(function (o) { return o.id === op.id; }).status === 'annule' && /590/.test(db.tables.hq_outbox.find(function (o) { return o.id === op.id; }).error) && db.tables.hq_leads.find(function (l) { return l.id === lp.id; }).status === 'a_contacter', 'ancienne offre : annulé au départ, le prospect revient à écrire');
    // K. les adresses lues sur les sites : le code collé devant (JSON, entités, adresse du site) disparaît
    const ND = require('../lib/chasse/nd-moteur');
    assert.deepStrictEqual(ND.extraireEmails('<script>{"t":"\\u003eavotreservice@gmail.com\\u003c/p\\u003e"}</script><p>www.plomberiedom.comcontact@plomberiedom.com</p> contact&#64;froid.fr', 'plomberiedom.com'), ['contact@plomberiedom.com', 'avotreservice@gmail.com', 'contact@froid.fr'], 'adresses propres : ni « u003e », ni l\'adresse du site collée devant');
    assert.ok(ND.nettoyerEmail('.comcontact@plomberiedom.com') === 'contact@plomberiedom.com' && ND.nettoyerEmail('jean.dupont@x.fr') === 'jean.dupont@x.fr' && ND.nettoyerEmail('a..b@x.fr') === null, 'une adresse propre ou rien');
    // L. un nouveau domaine qui a déjà un site passe par l'audit de Marcus (comme une fiche Google Maps)
    const DOMS = require('../lib/jobs/domaines');
    const vl = DOMS.versLead('mia-clean.fr', { score: 56, data: { email: { adresse: 'mia@outlook.fr', source: 'site' }, site: { etat: 'site', tels: ['0696000000'] }, signaux: [] } }, '2026-11-05');
    const vl2 = DOMS.versLead('kaz-mq.fr', { score: 60, data: { email: { adresse: 'kaz@gmail.com', source: 'site' }, site: { etat: 'construction' }, signaux: [] } }, '2026-11-05');
    assert.ok(vl.status === 'nouveau' && vl.website === 'https://mia-clean.fr' && vl2.status === 'a_contacter', 'nouveau domaine avec un site : audité d\'abord ; en construction : prêt tout de suite');
    // L2. une entreprise, un prospect : ses agences au même site et ses fiches au même numéro ne sont démarchées qu'une fois,
    // un STOP vaut pour toutes ; deux entreprises sur le même annuaire restent deux
    const EN = require('../lib/jobs/enrichir');
    const dd = EN.doublons([
      { id: 1, name: 'Plomberie Dom Lézarde', website: 'https://plomberiedom.com/', phone: '+596 596 57 14 80', status: 'nouveau' },
      { id: 2, name: 'Plomberie Dom Californie', website: 'http://www.plomberiedom.com/', phone: '+596 596 42 55 05', status: 'a_contacter' },
      { id: 3, name: 'Bleu Rouge', website: 'https://www.bleurouge.fr/agence-plomberie-dom', phone: '0596 57 14 80', status: 'nouveau' },
      { id: 4, name: 'Merine', website: 'https://www.welinkbuilders.fr/menuisier/merine-1176', phone: '+33 9 74 39 09 92', status: 'nouveau' },
      { id: 5, name: 'Tesselec', website: 'https://www.welinkbuilders.fr/electricien/tesselec-1102', phone: '+33 7 51 66 08 24', status: 'nouveau' },
      { id: 6, name: 'Clim Écrite', website: null, phone: '+596 696 11 11 11', status: 'contacte' },
      { id: 7, name: 'Clim Écrite bis', website: null, phone: '0696 11 11 11', status: 'stop' },
      { id: 8, name: 'Clim Écrite ter', website: null, phone: '+33 6 96 11 11 11', status: 'a_appeler' },
      { id: 9, name: 'Sutty Cédric', website: 'https://blog-sans-rapport.wordpress.com/?s=martinique', phone: '+596 696 19 34 55', status: 'a_appeler' },
      { id: 10, name: 'Auto Moto École BW', website: 'https://blog-sans-rapport.wordpress.com/?s=Martinique', phone: null, status: 'sans_contact' },
      { id: 11, name: 'Caisse Sécu Schœlcher', website: null, phone: '0820 22 25 55', status: 'a_appeler' },
      { id: 12, name: 'Mutuelle Ouest', website: null, phone: '+596 820 22 25 55', status: 'a_appeler' },
      { id: 13, name: 'Antilles Fermetures', website: 'https://antilles-fermetures.com', email: 'contact@antilles-fermetures.com', status: 'a_contacter' },
      { id: 14, name: 'Dirickx Martinique', website: 'https://antilles-fermetures.com/dirickx', email: 'contact@antilles-fermetures.com', status: 'nouveau' }
    ], new Set([6]));
    assert.ok(dd.get(1).garde.id === 2 && dd.get(3).garde.id === 2 && !dd.has(2) && !dd.has(4) && !dd.has(5) && !dd.has(6) && !dd.has(7) && dd.get(8).stop && dd.get(8).stop.id === 7, 'une entreprise, un prospect : ' + JSON.stringify(Array.from(dd.keys())));
    assert.ok(!dd.has(9) && !dd.has(10) && !dd.has(11) && !dd.has(12) && dd.get(14).garde.id === 13, 'un blog sans rapport ou un standard national ne font pas une entreprise ; la même adresse email, si');
    // M. les managers : une tâche à un automate est refusée (il ne lit pas les tâches), un rapport à un agent en pause monte
    // à son chef, la chaîne de production ne se met pas en pause par un manager
    env = await runtime.charger(db);
    const victor = env.agents.find(function (a) { return a.id === 'dircom_novalemo'; });
    const exV = tools.executeurs({ db: db, agent: victor, agents: env.agents, budget: env.budget, compteurs: C0() });
    const tM = await exV.assigner({ a: 'contacts', titre: 'Trouver 10 emails', consigne: 'Dix emails vérifiés.' });
    assert.ok(tM.erreur && /automate/.test(tM.erreur) && !db.tables.hq_tasks.some(function (t) { return t.agent_id === 'contacts' && t.title === 'Trouver 10 emails'; }), 'tâche à un automate : refusée, avec quoi faire à la place');
    const pM = await exV.regler_agent({ agent: 'contacts', actif: false });
    assert.ok(pM.erreur && db.tables.hq_agents.find(function (a) { return a.id === 'contacts'; }).status !== 'paused', 'la chaîne ne se met pas en pause par un manager');
    const ana = env.agents.find(function (a) { return a.id === 'emailing'; });
    const st0 = ana.status; ana.status = 'paused';
    const rM2 = await exV.rapporter({ a: 'emailing', sujet: 'Email 9', message: 'Prix faux.' });
    ana.status = st0;
    assert.ok(/en pause/.test(rM2) && db.tables.hq_messages.some(function (m) { return m.subject === 'Email 9' && m.to_id === ana.parent_id; }), 'rapport à un agent en pause : son chef le reçoit : ' + rM2);
    // M2. le budget du jour : Emma garde une réserve pour répondre (le reste de Novalemo s'arrête à 85 %, les autres
    // entreprises à 60 %), et Miranda ne prend jamais plus de la moitié du budget à elle seule
    const envB = await runtime.charger(db);
    const agentB = function (id) { return envB.agents.find(function (a) { return a.id === id; }); };
    envB.budget.jour_usd = 10;
    const peut = function (total, nova, studio, id) { envB.depense = total; envB.depenseSociete = { novalemo: nova, studio3d: studio }; return envB.peutDepenser(agentB(id)); };
    // depuis le 9 nov. 2026 : Novalemo a tout le budget jusqu'à 90 %, le Studio plus rien, les derniers 10 % à Emma
    assert.ok(peut(5, 5, 0, 'critique') && !peut(8, 6, 2, 'scenariste') && peut(8.5, 8.5, 0, 'demo') && !peut(9.2, 9.2, 0, 'critique') && !peut(9.2, 9.2, 0, 'demo') && peut(9.2, 9.2, 0, 'reponses') && !peut(10, 10, 0, 'reponses'), 'budget : Novalemo jusqu\'à 90 %, le Studio plus rien, les derniers 10 % du jour à Emma');
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    await db.insert('hq_runs', { agent_id: 'critique', started_at: new Date().toISOString(), ok: true, cost_usd: 0.6, summary: 'jugements' }, { returning: false });
    const jugB = fakes.MIRANDA.jugements;
    const rB = await CR.run({ db: db, budget: { jour_usd: 1 }, peutDepenser: function () { return true; }, limite: Date.now() + 200000, compteurs: C0() });
    delete process.env.CRON_SECRET;
    assert.ok(/part du budget/.test(rB.resume) && fakes.MIRANDA.jugements === jugB, 'Miranda : sa moitié du budget prise, elle reprend demain : ' + rB.resume);
    // N. la version 15 : la file à l'ancienne offre annulée, les adresses mal lues nettoyées, les nouveaux domaines avec un site
    // audités, les tâches données à des automates closes
    const db15 = DB.memory();
    await db15.insert('hq_config', [{ key: 'seed', value: { version: 14 } }, { key: 'budget', value: { jour_usd: 10, emails_jour: 50, apercus_jour: 20, places_jour: 80, envoi_auto: true } }], { returning: false });
    await runtime.semer(db15);
    db15.tables.hq_config.find(function (x) { return x.key === 'seed'; }).value.version = 14;
    const l15 = await db15.insert('hq_leads', [
      { company_id: 'novalemo', dedupe: 'v15:prix', source: 'maps', name: 'Radical', island: 'MQ', email: 'radical@gmail.com', email_source: 'site', status: 'brouillon', score: 70 },
      { company_id: 'novalemo', dedupe: 'v15:u003e', source: 'maps', name: 'A Votre Service', island: 'MQ', email: 'u003eavotreservice@gmail.com', email_source: 'site', status: 'a_contacter', score: 90 },
      { company_id: 'novalemo', dedupe: 'v15:point', source: 'maps', name: 'Plomberie Dom', island: 'MQ', email: '.comcontact@plomberiedom.com', email_source: 'site', status: 'a_contacter', score: 77 },
      { company_id: 'novalemo', dedupe: 'v15:dom', source: 'domaines', name: 'Mia-Clean', island: 'MQ', email: 'mia@outlook.fr', email_source: 'site', site_state: 'site', website: 'https://miaclean.fr', status: 'a_contacter', score: 56 },
      { company_id: 'novalemo', dedupe: 'v15:agence1', source: 'maps', name: 'Clim Cash Lamentin', island: 'MQ', website: 'https://www.climcash-martinique.fr/', phone: '+596 596 39 70 32', status: 'a_appeler', score: 70 },
      { company_id: 'novalemo', dedupe: 'v15:agence2', source: 'maps', name: 'Clim Cash Ducos', island: 'MQ', website: 'https://www.climcash-martinique.fr/', phone: '+596 596 39 11 25', status: 'a_appeler', score: 72 }
    ]);
    const o15 = (await db15.insert('hq_outbox', { lead_id: l15[0].id, company_id: 'novalemo', kind: 'prospection', status: 'pret', to_email: 'radical@gmail.com', subject: 'Le site de Radical', body: 'Prix : 590 € en une fois, ou 49 € par mois.' }))[0];
    const t15 = (await db15.insert('hq_tasks', { agent_id: 'contacts', from_id: 'dircom_novalemo', title: 'Corriger le lead 315', status: 'a_faire' }))[0];
    await runtime.semer(db15);
    const L15 = function (k) { return db15.tables.hq_leads.find(function (x) { return x.id === l15[k].id; }); };
    assert.ok(db15.tables.hq_outbox.find(function (o) { return o.id === o15.id; }).status === 'annule' && L15(0).status === 'a_contacter', 'v15 : l\'email à l\'ancienne offre est annulé, le prospect se réécrit');
    assert.ok(L15(1).email === 'avotreservice@gmail.com' && L15(2).email === 'contact@plomberiedom.com' && L15(3).status === 'nouveau', 'v15 : adresses nettoyées, nouveau domaine avec un site renvoyé à l\'audit : ' + JSON.stringify([L15(1).email, L15(2).email, L15(3).status]));
    assert.ok(L15(4).status === 'a_appeler' && L15(5).status === 'ecarte' && /Clim Cash Lamentin/.test(L15(5).reason), 'v15 : deux agences de la même entreprise, une seule démarchée');
    assert.ok(db15.tables.hq_tasks.find(function (t) { return t.id === t15.id; }).status === 'fait' && db15.tables.hq_messages.some(function (m) { return m.from_id === 'da' && /refont/.test(m.subject) && /ancienne offre/.test(m.body); }) && db15.tables.hq_config.find(function (x) { return x.key === 'seed'; }).value.version === require('../lib/config').SEED_VERSION, 'v15 : tâche d\'automate close, Louis prévenu par Iris');
    console.log('Audit des aperçus OK : grand titre (règles, sur-titre du métier et de la commune, posé par Iris), photo en haut de page, tuiles de services, rien de répété, listes relues, reprises rouvertes, prospects à appeler refaits, voisins sur le même template séparés, outil de fin redemandé, ancienne offre bloquée, adresses propres, nouveaux domaines audités, une entreprise un prospect, managers (automates, pauses), réserve d\'Emma et part de Miranda, version 15');
  }  // 36. LÉA DÉCRIT ET RANGE SES PHOTOS (nov. 2026) : deux banques (Pexels et Pixabay) cherchées ensemble, chaque photo
  // décrite (sa description devient le texte alternatif), rangée à la place qu'elle sert le mieux d'après ce qu'elle montre,
  // un second tour quand il manque le haut de page, des recherches par métier revues
  {
    const IM = require('../lib/sites/images'), T = require('../lib/sites/theme'), MI = require('../lib/missions');
    const sv = [{ titre: 'Installation', texte: 'Split ou gainable, posé proprement.', photo: 'air conditioner installation' }, { titre: 'Entretien', texte: 'Filtres et évacuation nettoyés.', photo: 'air conditioner filter cleaning' }, { titre: 'Dépannage', texte: 'On cherche la cause avant de réparer.' }];
    const clim = { v: 3, nom: 'Clim Décrite', activite: 'Climatisation', metier: 'Climatisation', secteur: 'climatisation', commune: 'Ducos', photo_hero: 'modern air conditioner living room', services: sv, contact: { tel: '+596696123400' } };
    process.env.HQ_PEXELS_KEY = 'pexels-test'; process.env.HQ_PIXABAY_KEY = 'pixabay-test';
    // a. les deux banques cherchées, leurs photos mêlées et regardées ensemble ; chaque photo posée porte sa description
    fakes.PEXELS.recherches.length = 0; fakes.PIXABAY.recherches.length = 0;
    const r1 = await IM.choisir(clim, {});
    assert.ok(fakes.PEXELS.recherches.length && fakes.PIXABAY.recherches.length && r1.photos.length >= 4 && r1.photos.every(function (p) { return /^Scène de métier n° \d+/.test(p.desc); }) && r1.notes.banques.join(',') === 'Pexels,Pixabay' && r1.photos.some(function (p) { return p.credit.source === 'Pixabay'; }) && ['pixabay', 'banques'].indexOf(r1.source) >= 0 && r1.notes.regardees > 24, 'deux banques cherchées et regardées ensemble, la meilleure photo gagne, chaque photo décrite : ' + r1.photos.map(function (p) { return p.role + ':' + p.credit.id; }).join(' '));
    assert.ok(r1.photos.every(function (p) { const f = Number(p.credit.id.slice(2)) % 10; return f !== 0 && f !== 4 && f !== 5; }), 'visages, logos et hors-sujet recalés dans les deux banques');
    // b. rangée d'après ce qu'elle montre : le service sans recherche à lui (Dépannage) reçoit la photo que Léa a vue pour lui
    fakes.VISION.places = function (id) { return id % 10 === 3 ? ['S3'] : ['H', 'A', 'B']; };
    const r2 = await IM.choisir(clim, {});
    fakes.VISION.places = null;
    const dep = r2.photos.find(function (p) { return p.role === 'service' && p.pour === 2; });
    assert.ok(dep && Number(dep.credit.id.slice(2)) % 10 === 3 && r2.photos.some(function (p) { return p.role === 'hero'; }), 'une photo cherchée pour le haut de page mais qui montre le dépannage va au dépannage : ' + r2.photos.map(function (p) { return p.role + (p.pour !== undefined ? p.pour : '') + ':' + p.credit.id; }).join(' '));
    // c. rien ne va au haut de page au premier regard : second tour, avec les autres recherches du métier
    const v0 = fakes.VISION.appels;
    fakes.PEXELS.recherches.length = 0;
    fakes.VISION.places = function () { return fakes.VISION.appels === v0 + 1 ? ['S1'] : ['H', 'A', 'B']; };
    const r3 = await IM.choisir(clim, {});
    fakes.VISION.places = null;
    assert.ok(fakes.VISION.appels === v0 + 2 && r3.photos.some(function (p) { return p.role === 'hero'; }) && fakes.PEXELS.recherches.indexOf('air conditioning unit installation') >= 0, 'second tour : un haut de page trouvé avec une autre recherche du métier : ' + fakes.PEXELS.recherches.join(', '));
    // d. Pixabay refuse sa clé : Pexels continue seul, la raison est notée
    fakes.PIXABAY.refus = true;
    const r4 = await IM.choisir(clim, {});
    fakes.PIXABAY.refus = false;
    assert.ok(r4.photos.length >= 3 && r4.photos.every(function (p) { return p.credit.source === 'Pexels'; }) && /Pixabay/.test(r4.erreur || ''), 'une banque en panne, l\'autre suffit : ' + r4.erreur);
    // e. la clé Pixabay est essayée avant d'être enregistrée (Mise en route, étape facultative)
    const jx0 = process.env.HQ_VERCEL_TOKEN; process.env.HQ_VERCEL_TOKEN = 'test-vercel';
    assert.ok(/clé Pixabay refusée/.test((await MI.enregistrer({ HQ_PIXABAY_KEY: 'mauvaise' })).erreur || ''), 'clé Pixabay refusée avec la raison');
    const okX = await MI.enregistrer({ HQ_PIXABAY_KEY: 'bonne-cle-pixabay' });
    if (jx0 === undefined) delete process.env.HQ_VERCEL_TOKEN; else process.env.HQ_VERCEL_TOKEN = jx0;
    assert.ok(okX.ok && okX.enregistre.indexOf('HQ_PIXABAY_KEY') >= 0, 'clé Pixabay essayée puis enregistrée : ' + JSON.stringify(okX));
    const etatM = await MI.etat(db);
    const ph2 = etatM.missions.find(function (m) { return m.id === 'photos2'; });
    assert.ok(ph2 && ph2.etapes[0].fait && etatM.missions.find(function (m) { return m.id === 'brancher'; }).etapes.find(function (e) { return e.id === 'photos'; }).fait, 'mise en route : Pexels fait, Pixabay en étape facultative');
    delete process.env.HQ_PIXABAY_KEY;
    // f. les recherches par métier : la location de matériel n'est plus une location de vacances, la finance a ses bureaux
    const lm = T.pourMetier('location de matériel'), fi = T.pourMetier('Courtage, services financiers'), ag = T.pourMetier('Agriculture, élevage'), lv = T.pourMetier('Location de voitures');
    assert.ok(lm.objectif === 'devis' && /equipment|excavator/.test(lm.photos.join(' ')) && /office|documents/.test(fi.photos.join(' ')) && /farm|plantation/.test(ag.photos.join(' ')) && /car/.test(lv.photos[0]) && T.pourMetier('climatisation').photos.length === 5 && Object.keys({}).length === 0, 'recherches par métier revues');
    assert.ok(IM.places(clim).reserve.length >= 1 && IM.places(clim).every(function (p) { return p.requetes.every(function (q) { return !IM.PERSONNES.test(q); }); }), 'une réserve de recherches pour le second tour, jamais de personnes');
    console.log('Photos OK : deux banques mêlées, chaque photo décrite (texte alternatif), rangée d\'après ce qu\'elle montre, second tour, une banque en panne n\'arrête rien, clé Pixabay en mise en route, recherches par métier revues');
  }  // 37. LES VIDÉOS ET LA CHAÎNE (nov. 2026) : une longue réponse (la scène 3D d'Oscar) arrive en flux, morceau par morceau,
  // au lieu de buter sur le délai d'une requête ; un flux muet est abandonné ; Victor règle la rotation de Jade (et rien
  // d'autre chez un automate) ; Marcus réveille Noé ; Louis qui lance l'envoi réveille Chloé (pas Ana, en pause)
  {
    const CL = require('../lib/claude');
    const outilEssai = { name: 'fiche_essai', description: 'La fiche.', input_schema: { type: 'object', properties: { sujets: { type: 'array', items: { type: 'string' } } } } };
    const corps = { model: 'claude-sonnet-5-5', max_tokens: 9000, system: [{ type: 'text', text: 'Essai du flux.' }], messages: [{ role: 'user', content: 'La fiche, longue.' }], tools: [outilEssai] };
    fakes.CLAUDE.modeEssai = null;
    const f0 = fakes.CLAUDE.flux || 0;
    const rf = await CL.appel(corps, 1, { flux: true });
    const rs = await CL.appel(corps, 1);
    const bF = rf.data.content.find(function (b) { return b.type === 'tool_use'; }), bS = rs.data.content.find(function (b) { return b.type === 'tool_use'; });
    assert.ok(rf.ok && (fakes.CLAUDE.flux || 0) === f0 + 1 && bF && JSON.stringify(bF.input) === JSON.stringify(bS.input) && Array.isArray(bF.input.sujets) && rf.data.stop_reason === rs.data.stop_reason && rf.data.usage.input_tokens === rs.data.usage.input_tokens && rf.data.usage.output_tokens === rs.data.usage.output_tokens, 'en flux, la même réponse qu\'en un bloc (outil recollé morceau par morceau, consommation comprise) : ' + JSON.stringify(bF && bF.input));
    const muet = Object.assign({}, corps, { system: [{ type: 'text', text: 'FLUX_MUET' }] });
    const t0 = Date.now();
    let refus = null;
    try { await CL.appel(muet, 1, { flux: true, silence: 150 }); } catch (e) { refus = e; }
    assert.ok(refus && /muette/.test(refus.message) && Date.now() - t0 < 3000, 'un flux qui se tait est abandonné (puis réessayé par l\'appelant) : ' + (refus && refus.message));
    // Victor règle la rotation de Jade, jamais sa cadence ni sa marche
    env = await runtime.charger(db);
    const vic = env.agents.find(function (a) { return a.id === 'dircom_novalemo'; });
    const exVic = tools.executeurs({ db: db, agent: vic, agents: env.agents, budget: env.budget, compteurs: C0() });
    const okJ = await exVic.regler_agent({ agent: 'chasse_maps', consigne_strategie: 'Métiers : climatisation, électricien\nZones : Le Lamentin, Ducos' });
    const koJ = await exVic.regler_agent({ agent: 'chasse_maps', cadence_min: 1440, consigne_strategie: 'Métiers : plombier' });
    const jade = db.tables.hq_agents.find(function (a) { return a.id === 'chasse_maps'; });
    assert.ok(okJ === 'réglé' && /Zones : Le Lamentin, Ducos/.test(jade.playbook) && koJ.erreur && /consigne_strategie seule/.test(koJ.erreur) && jade.cadence_min !== 1440, 'la rotation de Jade se règle par une consigne, sa cadence non');
    // Louis lance l'envoi : l'ordre va à Chloé, réveillée tout de suite (Ana, en pause, ne le lirait pas)
    const chloe = db.tables.hq_agents.find(function (a) { return a.id === 'redacteur'; });
    chloe.next_run_at = new Date(Date.now() + 5 * 3600000).toISOString();
    const PHx = require('../lib/sites/phase');
    const phase0 = (await PHx.lire(db)).phase;
    await agir('phase_sites', { phase: 'envoi' });
    assert.ok(Date.parse(chloe.next_run_at) <= Date.now() + 2 * 60000 && db.tables.hq_messages.some(function (m) { return m.to_id === 'redacteur' && /lance l'envoi/.test(m.subject); }), 'l\'envoi lancé réveille Chloé');
    await PHx.ecrire(db, phase0, 'test');
    console.log('Vidéos et chaîne OK : longues réponses en flux (outil recollé, consommation exacte), flux muet abandonné, rotation de Jade réglable par Victor (pas sa cadence), Chloé réveillée par le lancement de l\'envoi');
  }  // 38. CE QUE MIRANDA RELEVAIT SUR TOUS LES SITES (6 nov. 2026, 0 aperçu validé sur 60) : la note Google montrée une fois,
  // des numéros de section qui se suivent, la phrase du contact fidèle aux moyens de joindre, la grande tuile du bento avec
  // sa photo, les réponses de la FAQ ouvertes, ni code Google dans l'adresse ni +33 devant un numéro de Martinique, aucun
  // texte coupé ; Léa regarde aussi les photos prises sur le site de l'entreprise
  {
    const RD = require('../lib/sites/rendu'), BR = require('../lib/sites/rubriques'), CO = require('../lib/sites/composition'), AT = require('../lib/sites/atelier'), CR = require('../lib/jobs/critique'), MQ = require('../lib/martinique'), IM = require('../lib/sites/images');
    const ph = function (k, role, extra) { return Object.assign({ fichier: 'i' + k + '.jpg', sha: 'sha' + k, taille: 1000, l: 1920, h: 1280, alt: 'Climatiseur mural n° ' + k, role: role, credit: { id: 'px90' + k, source: 'Pexels', auteur: 'A', page: 'https://www.pexels.com/photo/' + k } }, extra || {}); };
    const specD = { v: 3, nom: 'Clim Défauts', activite: 'Climatisation', metier: 'Climatisation', secteur: 'climatisation', commune: 'Ducos', titre: 'Votre clim posée et entretenue', accroche: 'Pose et entretien de climatiseurs pour les maisons du centre.', objectif: 'devis', appel: 'Une clim à poser ou à réparer en urgence ce s…',
      services: [{ titre: 'Installation', texte: 'Split ou gainable, posé proprement.' }, { titre: 'Entretien', texte: 'Filtres et évacuation nettoyés.' }, { titre: 'Dépannage', texte: 'On cherche la cause avant de réparer.' }],
      atouts: [{ titre: 'Ponctuel', texte: 'On vient à l\'heure dite.' }, { titre: 'Propre', texte: 'Chantier laissé net.' }, { titre: 'Clair', texte: 'Le prix avant les travaux.' }],
      faq: [{ q: 'Vous venez à Ducos ?', r: 'Oui, et dans tout le centre.' }, { q: 'Un devis prend combien de temps ?', r: 'Nous passons dans la semaine.' }, { q: 'Vous entretenez toutes les marques ?', r: 'Oui, les grandes marques de split.' }],
      a_propos: 'Clim Défauts pose et entretient des climatiseurs à Ducos.', google: { note: 4.7, avis: 53 },
      contact: { tel: '+33596716670', adresse: 'JX76+HFQ, Ducos 97224, Martinique', maps: 'https://maps.google.com/?cid=1', horaires: ['Lundi : 07:30 – 17:00', 'Mardi : 07:30 – 17:00'] },
      photos: [ph(1, 'hero'), ph(2, 'service', { pour: 0, pour_titre: 'installation' }), ph(3, 'apropos')] };
    const compoD = { v: CO.VERSION_TPL, template: 'basalte', style: 'chantier', ambiance: 'franc', boutons: 'plein', mouvement: 'nette', fond: null, transition: null, numeros: { services: '01', apropos: '02', avis: '03', faq: '04', contact: '05' },
      blocs: [{ id: 'nav.x-barre', surface: 'fond', rubrique: 'nav' }, { id: 'hero.x-split', surface: 'fond', rubrique: 'hero' }, { id: 'services.x-bento', surface: 'fond', rubrique: 'services' }, { id: 'apropos.x-faits', surface: 'surface', rubrique: 'apropos' }, { id: 'avis.x-ligne', surface: 'teinte', rubrique: 'avis' }, { id: 'faq.x-colonnes', surface: 'fond', rubrique: 'faq' }, { id: 'contact.x-colonnes', surface: 'surface', rubrique: 'contact' }, { id: 'pied.x-simple', surface: 'fond', rubrique: 'pied' }] };
    const rD = RD.rendre({ slug: 'clim-defauts', spec: specD, version: 1 }, { mode: 'apercu', compo: compoD });
    const hD = rD.files.find(function (f) { return /clim-defauts\/index\.html$/.test(f.file); }).data;
    const corpsD = hD.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<head>[\s\S]*?<\/head>/, '');
    assert.ok((corpsD.match(/53 (avis|clients)/g) || []).length === 1 && !/r-avis-x-ligne/.test(hD) && /class="xs-b"/.test(hD), 'la note Google une seule fois (la pastille du haut de page), la bande d\'avis se retire : ' + (corpsD.match(/53 (avis|clients)/g) || []).length);
    const nums = (corpsD.match(/(\d{2}) — /g) || []).map(function (x) { return x.slice(0, 2); });
    assert.ok(nums.length >= 3 && nums.every(function (n, k) { return Number(n) === k + 1; }), 'les numéros des sections se suivent (la bande d\'avis retirée n\'en prend pas) : ' + nums.join(' '));
    const cols = (hD.match(/<span class="xco-n">(\d+)<\/span>/g) || []).map(function (x) { return x.replace(/\D/g, ''); });
    assert.ok(cols.join(',') === '01,02', 'les colonnes du contact numérotées à la suite (pas d\'email : Appeler 01, Nous trouver 02) : ' + cols.join(','));
    assert.ok(/Pour un devis, appelez-nous\./.test(hD) && !/avec plaisir|écrivez-nous/.test(hD), 'la phrase du contact dit ce qu\'on peut faire (un fixe seul : appeler), sans formule');
    assert.ok((hD.match(/<details class="xqi" open/g) || []).length === 3, 'trois questions : toutes les réponses ouvertes');
    assert.ok(!/JX76\+HFQ/.test(hD) && /Ducos 97224/.test(hD) && /tel:\+596596716670/.test(hD) && /0596 71 66 70/.test(hD) && !/\+33596/.test(hD), 'adresse sans code Google, numéro de Martinique en +596 (l\'appel compose le bon numéro)');
    assert.ok(!/urgence ce s/.test(hD) && /class="xbe-i g ph"/.test(hD), 'un texte coupé par l\'ancien moteur ne s\'affiche plus ; la grande tuile du bento porte une photo');
    const sansPh = Object.assign({}, specD, { photos: [] });
    assert.ok(!BR.possible(BR.VARIANTES['services.x-bento'], sansPh, RD.contexte({ slug: 'x', spec: sansPh }, { mode: 'apercu' }).ctx) && BR.possible(BR.VARIANTES['services.x-bento'], specD, RD.contexte({ slug: 'x', spec: specD }, { mode: 'apercu' }).ctx), 'sans photo, pas de bento (sa grande tuile restait vide)');
    assert.ok(MQ.e164('+33 6 96 12 34 56') === '+596696123456' && MQ.mobile('+33696123456') && MQ.e164('+33 6 12 34 56 78') === '+33612345678' && MQ.sansPlusCode('H24F+FJ2, Ducos 97224') === 'Ducos 97224', 'numéros des outre-mer écrits en +33 remis à leur indicatif (la métropole reste en +33), code Google retiré');
    // l'atelier ne coupe plus rien au milieu d'un mot
    const fA = AT.nettoyer({ nom: 'Kit Service', activite: 'Électricité', metier: 'Électricien', titre: 'Votre courant sûr et aux normes', accroche: 'Installation et dépannage électrique pour les maisons et les commerces.', appel: 'Un problème électrique ou une installation à faire ?', a_propos: 'Kit Service intervient chez les particuliers et les professionnels. Installation, mise aux normes, dépannage : nous travaillons proprement et nous expliquons chaque intervention avant de commencer. Nous intervenons dans tout le centre de la Martinique, avec un devis clair et un suivi après les travaux pour être sûrs que tout fonctionne bien chez vous.', services: [{ titre: 'Installation électrique', texte: 'Tableaux, prises, éclairage.' }] }, { name: 'Kit Service', sector: 'électricien', commune: 'Le Lamentin' }, { commune: 'Le Lamentin' });
    assert.ok(fA.appel === 'Un problème électrique ou une installation à faire ?' && /commencer\.$/.test(fA.a_propos) && !/…/.test(JSON.stringify(fA)), 'atelier : la question du contact entière, la présentation arrêtée à sa dernière phrase entière : ' + fA.a_propos.slice(-40));
    // Léa regarde les photos prises sur le site de l'entreprise : le logo (p4) et la photo hors sujet (p5) sortent, les
    // bonnes restent décrites, la grande devant pour le haut de page ; deux bonnes suffisent, pas de banque
    process.env.HQ_PEXELS_KEY = 'pexels-test';
    const sienne = function (n, l, h) { return { fichier: 'p' + n + '.jpg', sha: 'sh' + n, taille: 1000, l: l, h: h, alt: 'Clim Siennes', source: 'https://clim-siennes.fr/photo' + n + '.jpg' }; };
    const leadS = (await db.insert('hq_leads', { name: 'Clim Siennes', status: 'a_contacter', commune: 'Ducos', sector: 'climatisation' }))[0];
    const siteS = (await db.insert('hq_sites', { lead_id: leadS.id, slug: 'clim-siennes', status: 'apercu', version: 1, url_apercu: 'https://novalemo-martinique.vercel.app/a/clim-siennes/', spec: Object.assign({}, specD, { nom: 'Clim Siennes', photos: [sienne(4, 1400, 900), sienne(2, 900, 600), sienne(5, 1200, 800), sienne(1, 1600, 1000)] }), data: {} }))[0];
    const vis0 = fakes.VISION.appels;
    const jxL = process.env.HQ_VERCEL_TOKEN; process.env.HQ_VERCEL_TOKEN = 'test-vercel';
    const rL = await require('../lib/jobs/photos').run({ db: db, peutDepenser: function () { return true; }, limite: Date.now() + 200000 });
    if (jxL === undefined) delete process.env.HQ_VERCEL_TOKEN; else process.env.HQ_VERCEL_TOKEN = jxL;
    const apres = db.tables.hq_sites.find(function (x) { return x.id === siteS.id; });
    const sp = apres.spec.photos.filter(function (p) { return !p.credit; });
    assert.ok(fakes.VISION.appels > vis0 && sp.map(function (p) { return p.fichier; }).join(',') === 'p1.jpg,p2.jpg' && sp[0].hero === true && sp[1].hero === false && sp.every(function (p) { return /^Scène de métier n° 70\d/.test(p.alt) && p.vu === IM.VERSION; }) && apres.version === 2, 'ses photos regardées : p1 (grande) devant pour le haut de page, p2 gardée, décrites : ' + sp.map(function (p) { return p.fichier + ':' + p.hero; }).join(' ') + ' / ' + rL.resume);
    assert.ok((apres.spec.photos_ecartees || []).map(function (x) { return x.fichier + ':' + x.raison; }).join(',') === 'p4.jpg:texte ou logo,p5.jpg:hors sujet (3/10)' && !apres.spec.photos.some(function (p) { return p.credit; }) && apres.data.photos.v === IM.VERSION && apres.data.photos.source === 'site', 'le logo et la photo hors sujet sortent de la fiche (raison notée), deux bonnes photos à lui : pas de banque : ' + JSON.stringify(apres.spec.photos_ecartees) + ' / ' + JSON.stringify(apres.data.photos));
    const rS = RD.rendre({ slug: 'clim-siennes', spec: apres.spec, version: 2 }, { mode: 'apercu' });
    assert.ok(/img\/p1\.jpg/.test(rS.files[0].data) && !/img\/p4\.jpg|img\/p5\.jpg/.test(rS.files[0].data), 'le site montre ses bonnes photos, jamais celles écartées');
    const petite = RD.repartir({ photos: [Object.assign(sienne(2, 900, 600), { hero: false }), ph(1, 'hero')] });
    assert.ok(petite.hero && petite.hero.fichier === 'i1.jpg' && petite.apropos.fichier === 'p2.jpg', 'une petite photo à lui ne porte pas le haut de page (pixelisée) : elle sert plus bas');
    assert.ok(CR.VERSION === 4, 'Miranda v4 : tout est rejugé avec de nouvelles reprises');
    console.log('Défauts relevés par Miranda OK : note Google une fois, numéros qui se suivent, phrase du contact fidèle, bento avec sa photo, FAQ ouverte, adresse et numéro propres, aucun texte coupé, photos de l\'entreprise regardées par Léa, Miranda v4');
  }  // 39. LES EMAILS PARTENT (6 nov. 2026, Louis : « envoyer les mails absolument ») : un aperçu part dès que Miranda lui
  // donne 6/10 sur sa version en ligne (réglable), un aperçu prêt n'est plus retouché avant son premier email, la phase de
  // test est levée à la mise à jour et Chloé repart tout de suite
  {
    const CR = require('../lib/jobs/critique'), PHs = require('../lib/sites/phase'), IM = require('../lib/sites/images');
    const site = function (v, c) { return { id: 1, version: v, status: 'apercu', data: { critique: c } }; };
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    assert.ok(CR.peutPartir(site(3, { v: 3, version: 3, note: 6.5, verdict: 'a_refaire', abandon: true })).ok && CR.peutPartir(site(3, { v: 4, version: 3, note: 9, verdict: 'valide' })).ok, 'dès 6/10 sur la version en ligne, il part (même laissé par Miranda, même jugé par une version d\'avant)');
    const bas = CR.peutPartir(site(3, { v: 4, version: 3, note: 5.5, verdict: 'a_refaire' })), refait = CR.peutPartir(site(3, { v: 4, version: 2, note: 7 })), jamais = CR.peutPartir(site(3, null)), haut = CR.peutPartir(site(3, { v: 4, version: 3, note: 6.5 }), { note_envoi: 7 });
    assert.ok(!bas.ok && /5,5\/10, sous le seuil d'envoi \(6\)/.test(bas.raison) && refait.ok && !jamais.ok && /pas encore jugé/.test(jamais.raison) && !haut.ok && /seuil d'envoi \(7\)/.test(haut.raison), 'sous le seuil, jamais jugé, ou seuil relevé par Louis : il attend ; refait depuis sa dernière note (recomposé par Iris) : sa note compte');
    // Louis règle le seuil depuis la tour (Coûts, Les plafonds)
    await agir('budget', { note_envoi: '6.7' });
    assert.ok(db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value.note_envoi === 6.5, 'le seuil d\'envoi se règle depuis la tour, au demi-point');
    await agir('budget', { note_envoi: '6' });
    // le plafond du jour relevé depuis la tour : Chloé (et ceux que le budget avait mis en pause) repart tout de suite
    const jour0 = db.tables.hq_config.find(function (x) { return x.key === 'budget'; }).value.jour_usd;
    db.tables.hq_agents.filter(function (a) { return a.id === 'redacteur' || a.id === 'critique'; }).forEach(function (a) { a.next_run_at = new Date(Date.now() + 15 * 3600000).toISOString(); });
    const rB = await agir('budget', { jour_usd: String(jour0 + 5) });
    const chB = db.tables.hq_agents.find(function (a) { return a.id === 'redacteur'; }), miB = db.tables.hq_agents.find(function (a) { return a.id === 'critique'; });
    assert.ok(rB.reveilles && rB.reveilles.indexOf('redacteur') >= 0 && Date.parse(chB.next_run_at) <= Date.now() + 2 * 60000 && Date.parse(miB.next_run_at) <= Date.now() + 3 * 60000, 'plafond relevé : Chloé et Miranda repartent tout de suite au lieu d\'attendre minuit');
    chB.next_run_at = new Date(Date.now() + 15 * 3600000).toISOString();
    const rB2 = await agir('budget', { jour_usd: String(jour0) });
    assert.ok(!rB2.reveilles.length && Date.parse(chB.next_run_at) > Date.now() + 3600000, 'plafond baissé : personne n\'est réveillé');
    // un aperçu prêt chez un prospect à écrire : ni Miranda ni Léa n'y touchent avant son premier email
    const lP = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:pret', source: 'maps', name: 'Clim Prête', sector: 'climatisation', island: 'MQ', commune: 'Ducos', email: 'clim@prete-mq.fr', email_source: 'site', status: 'a_contacter', score: 80, apercu_etat: 'publie' }))[0];
    const spP = Object.assign(require('./vitrine').exemple('clim'), { nom: 'Clim Prête' });
    require('../lib/jobs/demo').composer(spP, { compos: [] });
    const sP = (await db.insert('hq_sites', { lead_id: lP.id, slug: 'clim-prete', status: 'apercu', version: 4, spec: spP, url_apercu: 'https://novalemo-martinique.vercel.app/a/clim-prete/', published_at: new Date().toISOString(), data: { critique: { v: 3, version: 4, note: 6.5, verdict: 'a_refaire', abandon: true } } }))[0];
    const jug0 = fakes.MIRANDA.jugements;
    await CR.run({ db: db, budget: { jour_usd: 50 }, peutDepenser: function () { return true; }, limite: Date.now() + 200000, compteurs: C0() });
    const sP1 = db.tables.hq_sites.find(function (x) { return x.id === sP.id; });
    assert.ok(sP1.version === 4 && sP1.data.critique.v === 3 && sP1.data.critique.note === 6.5, 'Miranda ne reprend pas un aperçu prêt à partir (il serait retenu le temps d\'un nouveau jugement) : ' + (fakes.MIRANDA.jugements - jug0) + ' jugement(s) ailleurs');
    const jxP = process.env.HQ_VERCEL_TOKEN; process.env.HQ_VERCEL_TOKEN = 'test-vercel'; process.env.HQ_PEXELS_KEY = 'pexels-test';
    await require('../lib/jobs/photos').run({ db: db, budget: { jour_usd: 50 }, peutDepenser: function () { return true; }, limite: Date.now() + 200000 });
    if (jxP === undefined) delete process.env.HQ_VERCEL_TOKEN; else process.env.HQ_VERCEL_TOKEN = jxP;
    const sP2 = db.tables.hq_sites.find(function (x) { return x.id === sP.id; });
    assert.ok(sP2.version === 4 && !(sP2.data.photos && sP2.data.photos.v === IM.VERSION), 'Léa non plus : il part tel quel');
    const lF = (await db.insert('hq_leads', { company_id: 'novalemo', dedupe: 'test:frais', source: 'maps', name: 'Clim Fraîche', sector: 'climatisation', island: 'MQ', commune: 'Ducos', email: 'clim@fraiche-mq.fr', email_source: 'site', status: 'a_contacter', score: 80, apercu_etat: 'publie' }))[0];
    const spF = Object.assign(require('./vitrine').exemple('clim'), { nom: 'Clim Fraîche' });
    require('../lib/jobs/demo').composer(spF, { compos: [] });
    const sF = (await db.insert('hq_sites', { lead_id: lF.id, slug: 'clim-fraiche', status: 'apercu', version: 1, spec: spF, url_apercu: 'https://novalemo-martinique.vercel.app/a/clim-fraiche/', published_at: new Date().toISOString(), data: { photos: { v: IM.VERSION } } }))[0];
    await db.update('hq_leads', { site_id: sF.id }, { eq: { id: lF.id } });
    process.env.CRON_SECRET = 'secret-du-cron-de-test-0123456789';
    db.tables.hq_sites.filter(function (x) { return x.id !== sF.id && x.status === 'apercu'; }).forEach(function (x) { x.data = Object.assign({}, x.data || {}, { critique: Object.assign({ v: CR.VERSION, version: x.version, note: 9, verdict: 'valide' }) }); });
    fakes.MIRANDA.notes = [6.5];
    await CR.run({ db: db, budget: { jour_usd: 50 }, peutDepenser: function () { return true; }, limite: Date.now() + 200000, compteurs: C0() });
    const sF1 = db.tables.hq_sites.find(function (x) { return x.id === sF.id; });
    assert.ok(sF1.data.critique && sF1.data.critique.note === 6.5 && sF1.data.critique.pret && sF1.version === 1 && CR.peutPartir(sF1).ok, 'un aperçu neuf jugé 6,5 chez un prospect à écrire : prêt, gardé tel quel (pas de reprise qui le retiendrait)');
    const tbP = await PHs.tableau(db);
    assert.ok(tbP.seuil === 6 && tbP.sites.some(function (x) { return x.id === sP.id && x.critique && x.critique.part; }) && tbP.valides >= 1, 'la tour le montre prêt à partir (6,5/10 part)');
    delete process.env.CRON_SECRET;
    // la mise à jour (version 17) lève la phase de test, réveille Chloé puis Yanis, et Miranda prévient Louis
    const db17 = DB.memory();
    await db17.insert('hq_config', [{ key: 'seed', value: { version: 16 } }, { key: 'budget', value: { jour_usd: 10, emails_jour: 50, apercus_jour: 20, places_jour: 80, envoi_auto: true } }], { returning: false });
    await runtime.semer(db17);
    db17.tables.hq_config.find(function (x) { return x.key === 'seed'; }).value.version = 16;
    await PHs.ecrire(db17, 'test', 'migration');
    db17.tables.hq_agents.filter(function (a) { return a.id === 'redacteur' || a.id === 'relanceur'; }).forEach(function (a) { a.next_run_at = new Date(Date.now() + 20 * 3600000).toISOString(); });
    await runtime.semer(db17);
    const ch17 = db17.tables.hq_agents.find(function (a) { return a.id === 'redacteur'; }), ya17 = db17.tables.hq_agents.find(function (a) { return a.id === 'relanceur'; });
    assert.ok((await PHs.lire(db17)).phase === 'envoi' && Date.parse(ch17.next_run_at) <= Date.now() + 2 * 60000 && Date.parse(ya17.next_run_at) <= Date.now() + 6 * 60000 && db17.tables.hq_messages.some(function (m) { return m.from_id === 'critique' && /dès 6\/10/.test(m.subject); }) && /note atteint 6/.test(db17.tables.hq_agents.find(function (a) { return a.id === 'critique'; }).charter), 'version 17 : phase de test levée, Chloé et Yanis réveillés, Louis prévenu, la consigne de Miranda suit');
    console.log('Envoi OK : un aperçu part dès 6/10 (seuil réglable depuis la tour), un aperçu prêt n\'est plus retouché avant son premier email, phase de test levée et Chloé réveillée à la mise à jour');
  }


  console.log('Garde-fous OK : ancien lien payé, doubles paiements, paiement de test, domaine raté, STOP (objet compris), usurpation (en-têtes), réessais, aperçu expiré, zone, liens nus, pagination, 70 commandes, 35 DNS en attente, Wix, agents en parallèle, retouches, verrous, achat sans réponse, domaines, clé de test, panne Stripe, commandes closes');
  }
  console.log('Pilote automatique OK :', fakes.VERCEL.deploiements.length, 'déploiements,', fakes.STRIPE.liens.length, 'lien(s) de paiement, domaine', site.domaine, ', CA', w.compteurs.ca_eur, '€');
  mail.forcer(null); delete process.env.HQ_MAIL_USER; delete process.env.HQ_MAIL_PASS; delete process.env.HQ_VERCEL_TOKEN; delete process.env.HQ_STRIPE_KEY;

  // 8. budget épuisé = plus aucun appel Claude
  await agir('budget', { jour_usd: 0 });
  const avant = fakes.appels();
  db.tables.hq_agents.forEach(function (a) { if (a.kind === 'llm' || a.id === 'demo') { a.next_run_at = new Date(Date.now() - 60000).toISOString(); a.status = 'idle'; } });
  await runtime.cycle({ db: db, secondes: 250 });
  assert.strictEqual(fakes.appels(), avant, 'plafond respecté');

  // 9. mode démo (sans base)
  DB.forcer(null);
  const d = await world.monde(null);
  assert.ok(d.demo && d.agents.length === require('../lib/seed').AGENTS.length);
  console.log('Démo OK. Tout est vert en', Math.round((Date.now() - t0) / 100) / 10, 's');
})().catch(function (e) { console.error('ÉCHEC :', e); process.exit(1); });
