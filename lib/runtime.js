// Le moteur : réveille les agents dont c'est l'heure, les fait travailler (Claude + outils, ou travail
// automatique), compte chaque dollar, respecte le plafond du jour, et garde la hiérarchie vivante.
'use strict';
const { open } = require('./db');
const { BUDGET_DEFAUT, FABRICATION, CYCLE_SECONDES, ECHEANCE_MARGE_S, AGENTS_EN_PARALLELE, SEED_VERSION, MODELS, agentsActifs } = require('./config');
const garde = require('./garde');
const { COMPANIES, AGENTS, PROPOSALS } = require('./seed');
const { converse } = require('./claude');
const { definitions, executeurs } = require('./tools');
const { construire } = require('./context');
const { lirePage } = require('./web');
const { jourGP, minuitGP, court, nettoie } = require('./util');

const JOBS = {
  domaines: require('./jobs/domaines'),
  maps: require('./jobs/maps'),
  enrichir: require('./jobs/enrichir'),
  portfolio: require('./jobs/portfolio'),
  github: require('./jobs/github'),
  controle: require('./jobs/controle'),
  registre: require('./jobs/registre'),
  demo: require('./jobs/demo'),
  direction: require('./jobs/direction'),
  photos: require('./jobs/photos'),
  juridique: require('./jobs/juridique'),
  livraison: require('./jobs/livraison'),
  critique: require('./jobs/critique'),
  studio_scripts: require('./jobs/studio_scripts'),
  studio_scenes: require('./jobs/studio_scenes'),
  studio_usine: require('./jobs/studio_usine'),
  studio_critique: require('./jobs/studio_critique'),
  studio_langues: require('./jobs/studio_langues'),
  studio_actu: require('./jobs/studio_actu'),
  studio_hooks: require('./jobs/studio_hooks'),
  studio_viral: require('./jobs/studio_viral'),
  studio_verif: require('./jobs/studio_verif'),
  studio_plume: require('./jobs/studio_plume'),
  // 12 nov. 2026 : le premier email et la relance sont le message de Louis, écrit par le code (lib/accroche.js)
  ecrire: require('./jobs/ecrire'),
  relancer: require('./jobs/relancer')
};
const ENVOI = require('./jobs/envoi');
const BOITE = require('./jobs/boite');

const RANG = { agent: 0, manager: 1, rh: 2, directeur: 3, dg: 4, pdg: 5 };
// stratégies réécrites par le code à une montée de version (sinon chaque agent garde la sienne)
// (3 : la stratégie de Lucas après la seconde relecture ; 4 : l'offre au mois dans les angles de Victor, Ana et Chloé ;
// 8 : le pôle écriture, les tests de messages et Emma qui se présente comme l'assistante IA de Louis)
const MIGRATIONS = { 2: ['dg_novalemo', 'dircom_novalemo', 'rh_novalemo', 'emailing', 'contacts', 'chasse_domaines', 'chasse_maps', 'chasse_registre', 'redacteur', 'relanceur', 'reponses', 'partenaires', 'inbound', 'analyste', 'chef_prod', 'demo', 'livraison'], 3: ['livraison'], 4: ['dircom_novalemo', 'emailing', 'redacteur'], 5: ['livraison', 'dircom_novalemo', 'emailing', 'redacteur'], 6: ['demo', 'reponses'], 7: ['demo', 'reponses', 'da', 'chef_prod', 'livraison'], 8: ['dircom_novalemo', 'emailing', 'redacteur', 'reponses'], 9: ['dircom_novalemo', 'emailing', 'redacteur', 'reponses', 'demo', 'da', 'photos', 'chef_prod', 'contacts'], 12: ['dg_studio', 'dired_studio', 'tendances', 'scenariste', 'animateur', 'monteur'], 14: ['dired_studio', 'scenariste', 'animateur', 'critique_video', 'localisation'], 20: ['redacteur', 'relanceur', 'reponses', 'dircom_novalemo', 'emailing'], 21: ['relanceur'] };
// postes qui changent de nature à une montée de version (un agent IA devient un travail automatique, un poste en attente
// prend un autre nom) : la fiche, le travail, la cadence et le nom suivent le code
// (12 : le Studio 3D se branche sur l'usine ; Clara, Oscar et la cheffe de fabrication deviennent des travaux automatiques ;
// 14 : la salle d'écriture du Studio, la cheffe de fabrication s'appelle Elsa, Lina reste le prénom du portfolio)
// (20 : Chloé et Yanis n'écrivent plus avec l'IA : le premier email et la relance sont le message de Louis, rempli par le code)
const POSTES_CHANGES = { 12: ['scenariste', 'animateur', 'monteur'], 14: ['monteur'], 20: ['redacteur', 'relanceur'] };
// plafonds par défaut relevés par une version : un plafond resté à l'ancienne valeur par défaut prend la nouvelle
// ceux qui répondent aux clients et aux prospects : la fin du budget du jour leur est réservée
const RESERVE_CLIENTS = ['reponses'];
// la part de chaque entreprise dans le budget du jour, comptée sur ce qu'elle a dépensé elle-même : aucune ne mange celle
// des autres (le Studio ne fabriquait plus rien dès le milieu de la matinée, Novalemo ayant tout pris). Réglable dans la
// configuration du budget (parts : { novalemo: 0.65, ... }).
// (9 nov. 2026 : seule la chaîne Novalemo travaille, elle a tout le budget ; les autres n'ont rien)
const PARTS = { novalemo: 1, studio3d: 0 };
const PART_AUTRES = 0.05;
const PLAFONDS = { 8: { emails_jour: [25, 50], apercus_jour: [12, 20] }, 11: { places_jour: [25, 80] } };
const NOMS_PLAFONDS = { emails_jour: 'emails par jour', apercus_jour: 'aperçus par jour', places_jour: 'recherches Google Maps par jour (2,80 $ par jour au plus)' };
const nowIso = function () { return new Date().toISOString(); };

/* ── fondation (premier branchement, puis nouveaux postes du code) ── */
function sieges(liste) {
  const ordre = { pdg: 0, dg: 1, directeur: 2, rh: 3, manager: 4, agent: 5 };
  const parBoite = {};
  liste.forEach(function (a, k) { (parBoite[a.company_id] = parBoite[a.company_id] || []).push({ a: a, k: k }); });
  const seat = {};
  Object.keys(parBoite).forEach(function (c) {
    parBoite[c].sort(function (x, y) { return (ordre[x.a.tier] - ordre[y.a.tier]) || (x.k - y.k); }).forEach(function (x, i) { seat[x.a.id] = i; });
  });
  return seat;
}

async function semer(db) {
  const cfg = await db.one('hq_config', { eq: { key: 'seed' } });
  const version = (cfg && cfg.value && cfg.value.version) || 0;
  if (version >= SEED_VERSION) return { seme: false };
  const verrou = await db.rpc('hq_lock', { p_name: 'seed', p_seconds: 90 });
  if (!verrou) return { seme: false, encours: true };
  try { return await semerVraiment(db, version); }
  finally { await db.rpc('hq_unlock', { p_name: 'seed' }).catch(function () {}); }
}

function profondeur(a, parId) { let d = 0, cur = a; while (cur && cur.parent_id && d < 20) { cur = parId[cur.parent_id]; d++; } return d; }

async function semerVraiment(db, version) {
  const t = Date.now();
  const existantsC = await db.select('hq_companies', { select: 'id,status' });
  const idsC = new Set(existantsC.map(function (c) { return c.id; }));
  const nouvellesC = COMPANIES.filter(function (c) { return !idsC.has(c.id); }).map(function (c) { return Object.assign({}, c); });
  if (nouvellesC.length) await db.insert('hq_companies', nouvellesC, { returning: false });
  for (const c of COMPANIES.filter(function (x) { return idsC.has(x.id); })) {
    const ex = existantsC.find(function (e) { return e.id === c.id; });
    const patch = { tagline: c.tagline, color: c.color, mission: c.mission, updated_at: nowIso() };
    if (c.context && !(ex.status === 'active' && c.status === 'proposee')) patch.context = c.context;
    await db.update('hq_companies', patch, { eq: { id: c.id } });
  }
  const existantsA = await db.select('hq_agents', { select: 'id,kind,status' });
  const idsA = new Set(existantsA.map(function (a) { return a.id; }));
  const seat = sieges(AGENTS);
  const lignes = [];
  const savoir = [];
  AGENTS.forEach(function (a) {
    if (idsA.has(a.id)) return;
    lignes.push({
      id: a.id, company_id: a.company_id, parent_id: a.parent_id || null, name: a.name, title: a.title, tier: a.tier, kind: a.kind, job: a.job || null, model: a.model || 'fast',
      mission: a.mission, charter: a.charter, playbook: a.playbook || '', tools: a.tools || [], cadence_min: a.cadence_min || 1440,
      next_run_at: a.kind === 'attente' ? null : new Date(t + (a.start || 30) * 60000).toISOString(), status: a.kind === 'attente' ? 'attente' : 'idle',
      waiting_for: a.waiting_for || null, stats: { web: a.web || 0, runs: 0, cout: 0 }, seat: seat[a.id], origin: 'fondation', created_by: 'fondation'
    });
    (a.knowledge || []).forEach(function (k) { savoir.push({ agent_id: a.id, kind: 'fait', content: k, weight: 8, source: 'fondation' }); });
  });
  if (lignes.length) {
    // par niveau hiérarchique : un chef existe toujours avant ses équipes (clé étrangère)
    const parId = {};
    AGENTS.forEach(function (a) { parId[a.id] = a; });
    const niveaux = {};
    lignes.forEach(function (l) { const d = profondeur(parId[l.id], parId); (niveaux[d] = niveaux[d] || []).push(l); });
    for (const d of Object.keys(niveaux).map(Number).sort(function (x, y) { return x - y; })) await db.insert('hq_agents', niveaux[d], { returning: false });
  }
  // postes existants : la fiche et les outils suivent le code, la stratégie et la cadence restent celles de l'agent
  // (sauf migration voulue : version 2 = Novalemo passe en Martinique uniquement et en pilote automatique)
  const forcees = new Set(), changes = new Set();
  Object.keys(MIGRATIONS).forEach(function (v) { if (Number(v) > version) MIGRATIONS[v].forEach(function (id) { forcees.add(id); }); });
  if (version > 0) Object.keys(POSTES_CHANGES).forEach(function (v) { if (Number(v) > version) POSTES_CHANGES[v].forEach(function (id) { changes.add(id); }); });
  for (const a of AGENTS.filter(function (x) { return idsA.has(x.id); })) {
    const ex = existantsA.find(function (e) { return e.id === a.id; });
    const patch = { charter: a.charter, mission: a.mission, title: a.title, tools: a.tools || [], waiting_for: a.waiting_for || null, updated_at: nowIso() };
    if ((ex.kind === 'attente' && a.kind !== 'attente') || (changes.has(a.id) && ex.kind !== a.kind)) Object.assign(patch, { kind: a.kind, job: a.job || null, model: a.model || 'fast', cadence_min: a.cadence_min || 1440, status: a.kind === 'attente' ? 'attente' : 'idle', next_run_at: a.kind === 'attente' ? null : new Date(t + (a.start || 10) * 60000).toISOString() });
    if (changes.has(a.id)) patch.name = a.name;
    if (forcees.has(a.id)) patch.playbook = a.playbook || '';
    await db.update('hq_agents', patch, { eq: { id: a.id } });
  }
  if (savoir.length) await db.insert('hq_knowledge', savoir, { returning: false });
  if (version > 0) {
    const b = await db.one('hq_config', { eq: { key: 'budget' } });
    if (b && b.value) {
      const v = Object.assign({}, b.value);
      let change = false;
      const faits = [];
      Object.keys(PLAFONDS).forEach(function (n) { if (Number(n) > version) Object.keys(PLAFONDS[n]).forEach(function (k) { if (Number(v[k]) === PLAFONDS[n][k][0]) { v[k] = PLAFONDS[n][k][1]; change = true; faits.push((NOMS_PLAFONDS[k] || k) + ' : ' + PLAFONDS[n][k][0] + ' à ' + PLAFONDS[n][k][1]); } }); });
      if (change) {
        await db.update('hq_config', { value: v, updated_at: nowIso() }, { eq: { key: 'budget' } });
        // une valeur égale à l'ancien défaut a pu être choisie par Louis : il est prévenu, il la remet en un clic
        await db.insert('hq_messages', { from_id: 'controleur', to_id: 'louis', company_id: 'groupe', kind: 'note', subject: 'Plafonds relevés', body: 'Ils étaient aux anciennes valeurs par défaut, je les ai relevés : ' + faits.join(', ') + '. La boîte suit toujours sa chauffe (8 emails par jour au départ, plus si elle reste saine) : le plafond ne joue qu\'au bout. Si l\'ancienne valeur était ton choix, remets-la dans Gestion, Coûts et budget.' }, { returning: false });
      }
    }
  }
  // version 9 : le nouveau moteur des sites arrive en phase de test (aucun premier email tant que Louis n'a pas regardé
  // les nouveaux aperçus) ; les adresses devinées (contact@ du domaine) ne sont plus jamais écrites à froid
  if (version > 0 && version < 9) {
    const PHs = require('./sites/phase');
    const ph = await db.one('hq_config', { eq: { key: PHs.CLE } }).catch(function () { return null; });
    if (!ph) await PHs.ecrire(db, 'test', 'migration');
    // y compris ceux dont le premier email attendait déjà dans la file : il est annulé
    const devinees = await db.select('hq_leads', { select: 'id,phone,reason,status', eq: { email_source: 'devine' }, in: { status: ['a_contacter', 'brouillon'] }, limit: 2000 }).catch(function () { return []; });
    for (const l of devinees) {
      await db.update('hq_leads', { status: l.phone ? 'a_appeler' : 'sans_contact', reason: String('Adresse email devinée, pas vue sur son site. ' + (l.reason || '')).slice(0, 300), updated_at: nowIso() }, { eq: { id: l.id, status: l.status } });
      await db.update('hq_outbox', { status: 'annule', error: 'adresse devinée : jamais de premier email', updated_at: nowIso() }, { eq: { lead_id: l.id, kind: 'prospection', status: 'pret' } }).catch(function () { return null; });
    }
    await db.insert('hq_messages', { from_id: 'chef_prod', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Nouveau moteur des sites : phase de test', body: 'Les aperçus se refont sur la bibliothèque de rubriques (animations, fonds travaillés, photos enfin posées par Léa) et Miranda les critique un à un. Aucun premier email ni relance ne part pendant le test ; les réponses aux conversations continuent. ' + (devinees.length ? devinees.length + ' prospect(s) à adresse devinée passent en appel. ' : '') + 'Quand les sites te plaisent : la tour, Novalemo, Sites en test, « Lancer l\'envoi ».' }, { returning: false });
  }
  // version 11 : Jade cherche deux fois plus souvent (toutes les 90 minutes, six recherches) pour remplir le plafond relevé ;
  // les entreprises écartées pour « un vrai site » sont réauditées (l'audit voit maintenant les sites vraiment datés), sauf
  // celles à qui on a déjà écrit
  if (version > 0 && version < 11) {
    await db.update('hq_agents', { cadence_min: 90 }, { eq: { id: 'chasse_maps', cadence_min: 180 } }).catch(function () { return null; });
    const ecartes = await db.select('hq_leads', { select: 'id,reason', eq: { status: 'ecarte', site_state: 'correct' }, limit: 2000 }).catch(function () { return []; });
    const deja = new Set((await db.select('hq_outbox', { select: 'lead_id', limit: 5000 }).catch(function () { return []; })).map(function (o) { return o.lead_id; }));
    // repartis de leur note d'origine (l'écart l'avait plafonnée à 25 : un site daté retrouvé serait resté sous le seuil
    // des aperçus) et de la seule raison de Jade (l'audit écrit la sienne)
    for (const l of ecartes) {
      if (!/a déjà un vrai site/.test(l.reason || '') || deja.has(l.id)) continue;
      const origine = String(l.reason || '').split(' ; ')[0].slice(0, 300);
      await db.update('hq_leads', { status: 'nouveau', score: /site faible/.test(origine) ? 66 : 50, reason: origine, updated_at: nowIso() }, { eq: { id: l.id, status: 'ecarte' } }).catch(function () { return null; });
    }
    // les aperçus des prospects à appeler (ou dont l'email attend) que Léa avait pris pour déjà montrés : personne ne les a
    // vus, elle les reprend avec ses nouvelles recherches (puis Miranda les juge)
    const PAS_MONTRE = require('./jobs/critique').PAS_MONTRE;
    const sitesL = await db.select('hq_sites', { select: 'id,lead_id,ph:data->photos', in: { status: ['brouillon', 'apercu'] }, limit: 2000 }).catch(function () { return []; });
    const pris = sitesL.filter(function (x) { const ph = x.ph !== undefined ? x.ph : (x.data && x.data.photos); return x.lead_id && ph && ph.rien === 'déjà montré au prospect'; });
    const leadsL = pris.length ? await db.select('hq_leads', { select: 'id,status', in: { id: pris.map(function (x) { return x.lead_id; }) } }).catch(function () { return []; }) : [];
    for (const x of pris) {
      const l = leadsL.find(function (y) { return y.id === x.lead_id; });
      if (!l || PAS_MONTRE.indexOf(l.status) < 0) continue;
      await require('./db').majFraiche(db, 'hq_sites', x.id, function (f) { return { data: Object.assign({}, f.data || {}, { photos: { v: 0, le: nowIso(), par: 'migration' } }) }; }).catch(function () { return null; });
    }
  }
  // version 10 (et toute migration suivante) : un nouveau moteur arrive, la chaîne des aperçus se remet au travail tout
  // de suite au lieu d'attendre la fin de ses pauses (Marcus audite, Noé fabrique, Iris recompose, Léa illustre, Miranda
  // juge)
  if (version > 0 && version < SEED_VERSION) {
    await db.update('hq_agents', { next_run_at: nowIso() }, { in: { id: ['contacts', 'demo', 'da', 'photos', 'critique'] }, neq: { status: 'paused' } }).catch(function () { return null; });
  }
  // version 13 : les 40 templates (fonds clairs, un seul bloc contact, plus de numéro géant ni de rubrique de remplissage) et
  // le panneau des aperçus (retouches, images, paiement direct) ; Iris recompose les aperçus en attente, déjà envoyés
  // compris, Lucas les republie, Miranda les rejuge avec ses critères durcis
  if (version > 0 && version < 13) {
    await db.insert('hq_messages', { from_id: 'da', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Les aperçus passent sur les 40 templates', body: 'Je recompose tous les aperçus qui attendent un paiement, ceux déjà envoyés compris (même lien) : chacun prend un des 40 templates, fond clair, un seul bloc contact, des sections qui disent quelque chose. Le bouton « Je veux ce site » devient un panneau : le prospect y liste ses retouches, dépose ses photos et son logo (tout arrive chez Emma), ou paie directement, 490 € ou 45 € par mois. Miranda rejuge chaque site avec ses critères durcis.' }, { returning: false }).catch(function () { return null; });
  }
  // version 15 (l'audit de novembre) : un email qui attendait dans la file avec l'ancienne offre (590 €, 49 € par mois) est
  // annulé et se réécrit ; les adresses mal lues sur les sites (« u003econtact@... », « .comcontact@... ») sont nettoyées ;
  // les prospects des nouveaux domaines qui ont déjà un site passent par l'audit de Marcus (un vrai site est écarté) ; les
  // tâches données à des automates (qui ne lisent pas les tâches) sont closes
  if (version > 0 && version < 15) {
    const bilan = await auditNovembre(db).catch(function (e) { return { erreur: e.message }; });
    await db.insert('hq_messages', { from_id: 'da', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Les aperçus se refont avant l\'envoi', body: 'Je reprends les aperçus pas encore montrés, prospects à appeler compris : un vrai grand titre au premier écran (le métier et la commune passent au-dessus, plus jamais la commune en lettres géantes), une photo en haut de page dès qu\'il y en a une, des hauts de page sans photo redessinés, plus aucune information répétée, et deux entreprises voisines du même métier n\'ont plus le même template. Miranda les rejuge tous, refus d\'avant compris.' + (bilan.prix ? ' ' + bilan.prix + ' email(s) en attente annonçaient l\'ancienne offre (590 € ou 49 € par mois) : annulé(s), Chloé les réécrit au bon prix.' : '') + (bilan.emails ? ' ' + bilan.emails + ' adresse(s) mal lue(s) sur des sites corrigée(s).' : '') + (bilan.audits ? ' ' + bilan.audits + ' prospect(s) de nouveaux domaines qui ont déjà un site repassent par l\'audit de Marcus.' : '') + (bilan.doublons ? ' ' + bilan.doublons + ' fiche(s) en double d\'une même entreprise (agences au même site, même numéro) écartée(s) : chaque entreprise n\'est démarchée qu\'une fois.' : '') }, { returning: false }).catch(function () { return null; });
  }
  // version 16 : Léa reprend les photos des aperçus pas encore montrés (deux banques, chaque photo décrite et rangée à sa
  // place), le budget se partage par entreprise, les longues réponses du Studio arrivent en flux
  if (version > 0 && version < 16) {
    const pixabay = !!String(process.env.HQ_PIXABAY_KEY || '').trim();
    await db.insert('hq_messages', { from_id: 'photos', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Je reprends les photos des aperçus', body: 'Je repasse sur les aperçus pas encore montrés : je cherche les photos du métier ' + (pixabay ? 'sur Pexels et Pixabay' : 'sur Pexels') + ', je décris chacune (ce qu\'on y voit : c\'est aussi son texte pour Google), je ne garde que les nettes et justes, sans visage ni logo, et je les range à la place qu\'elles servent le mieux (haut de page, services, présentation). S\'il en manque, je refais un tour de recherche. Miranda juge ensuite.' + (pixabay ? '' : ' Pour deux fois plus de choix : la tour, Mise en route, « Plus de photos pour les aperçus », la clé Pixabay (gratuite, 2 minutes).') }, { returning: false }).catch(function () { return null; });
  }
  // version 17 (6 nov. 2026, Louis : « envoyer les mails absolument ») : un aperçu part dès que Miranda lui donne 6/10 sur
  // sa version en ligne (réglable : budget.note_envoi), elle continue de le reprendre pour viser 8 ; la phase de test est
  // levée et Chloé, puis Yanis, repartent tout de suite
  if (version > 0 && version < 17) {
    const PH17 = require('./sites/phase'), BX17 = require('./jobs/boite');
    if ((await PH17.lire(db)).phase === 'test') await PH17.ecrire(db, 'envoi', 'louis');
    await BX17.reveiller(db, 'redacteur', 1).catch(function () { return null; });
    await BX17.reveiller(db, 'relanceur', 5).catch(function () { return null; });
    await db.insert('hq_messages', { from_id: 'critique', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Les emails partent dès 6/10', body: 'Je ne retiens plus les emails jusqu\'à 8 : un aperçu part chez le prospect dès que je lui donne 6/10 sur sa version en ligne. Je continue de faire refaire les autres pour les monter, et un aperçu prêt n\'est plus retouché avant son premier email. Le seuil se règle dans la configuration du budget (note_envoi). La phase de test est levée : Chloé écrit, Yanis relance, au rythme de ta boîte.' }, { returning: false });
  }
  // version 18 (6 nov. 2026) : la réponse de Chloé était coupée par la longueur en plein outil (six emails dans 3 000
  // jetons) et rien n'était écrit ; elle a maintenant la place, et repart tout de suite
  if (version > 0 && version < 18) {
    const BX18 = require('./jobs/boite');
    await BX18.reveiller(db, 'redacteur', 1).catch(function () { return null; });
    await BX18.reveiller(db, 'relanceur', 4).catch(function () { return null; });
  }
  // version 19 (9-10 nov. 2026, Louis : « que Novalemo », « pas 100 $ par semaine », après 92 $ dépensés en 6 jours pour
  // 16 emails) : seule la chaîne Novalemo travaille, 1 $ par jour et 25 $ par mois au plus, comptés appel par appel,
  // Miranda juge sur Sonnet, et la boîte reprend si sa pause ne venait que des vieilles adresses devinées
  if (version > 0 && version < 19) {
    const b19 = await recentrer(db).catch(function (e) { return { erreur: e.message }; });
    await db.insert('hq_messages', { from_id: 'controleur', to_id: 'louis', company_id: 'groupe', kind: 'note', subject: 'La tour ne fait plus que Novalemo', body: 'Seule la chaîne qui rapporte travaille : trouver les entreprises, fabriquer leur aperçu quand l\'email peut partir, écrire, relancer, répondre. ' + (b19.pauses ? b19.pauses + ' agents sont en pause (Studio 3D, E-commerce, Labo, direction, RH) : rien n\'est supprimé, ils peuvent être rallumés. ' : '') + 'Deux plafonds IA, comptés appel par appel sur la vraie dépense : ' + (b19.plafond != null ? String(b19.plafond).replace('.', ',') : '1') + ' $ par jour et ' + (b19.plafond_mois != null ? String(b19.plafond_mois).replace('.', ',') : '25') + ' $ par mois. La tour s\'arrête toute seule quand l\'un est atteint (reprise le lendemain, ou le 1er du mois). Miranda juge sur Sonnet, seulement les aperçus qui vont partir. Noé ne fabrique plus d\'aperçu pour un prospect sans email, et pas plus que ce que la boîte peut envoyer.' + (b19.boite ? ' ' + b19.boite : '') }, { returning: false });
  }
  // version 20 (12 nov. 2026, Louis : « les mails ne marchent clairement pas, une phrase agressive dès le début ça braque »,
  // « à 99 € le site c'est déjà très bien ») : une seule offre à 99 €, le premier email et la relance sont le message de
  // Louis écrit par le code (plus aucun coût d'IA pour écrire), tout ce qui attendait dans la file avec l'ancien ton est
  // annulé et réécrit, et l'envoi coupé le 12 novembre reprend
  if (version > 0 && version < 20) {
    const b20 = await passerA99(db).catch(function (e) { return { erreur: e.message }; });
    await db.insert('hq_messages', { from_id: 'redacteur', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Ton message, à 99 €', body: 'Les premiers emails sont maintenant ton message, mot pour mot, rempli pour chaque entreprise : je suis tombé sur vous, vos avis Google, pas de site (ou un site qui mérite une version plus récente), j\'ai pris un peu d\'avance, le lien derrière « Voir votre site », tout est modifiable en bas de la page, 99 € en une fois, fait avec l\'aide de l\'IA, Studio Novalem pour les gros projets. Plus aucun appel à l\'IA pour écrire.' + (b20.annules ? ' ' + b20.annules + ' email(s) qui attendaient avec l\'ancien ton (490 €) sont annulés et réécrits.' : '') + (b20.boite ? ' ' + b20.boite : '') + (b20.rates ? ' ' + b20.rates + ' aperçu(s) « ratés » parce que le compte Anthropic refusait tout repartent dans la file de Noé.' : '') + ' Ceux qui avaient reçu l\'ancien email reçoivent une relance avec le nouveau prix. Et sur chaque aperçu, le prospect peut modifier lui-même ses textes et ses photos (« Modifier moi-même ») : tu es prévenu dès qu\'il le fait.' }, { returning: false });
  }
  // version 21 (14 nov. 2026, Louis : « on a largement assez de sites faits et envoyés, il faut les relancer maintenant »,
  // sans coûter des centaines d'euros) : la fabrication passe en pause (budget.fabrication), Yanis relance trois fois au
  // plus (J+3, J+8, J+15), le panneau de l'aperçu dit quand un prospect l'ouvre vraiment
  if (version > 0 && version < 21) {
    // mis en pause à la main le 14 nov. pour arrêter la dépense avant ce déploiement : le réglage de la fabrication prend
    // le relais (une vraie pause, posée pour une autre raison, reste)
    for (const id of FABRICATION) await db.update('hq_agents', { status: 'idle', current_task: null, next_run_at: nowIso(), updated_at: nowIso() }, { eq: { id: id, status: 'paused', current_task: PAUSE_RELANCE } }).catch(function () { return null; });
    await db.insert('hq_messages', { from_id: 'relanceur', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Mode relance : on vend les aperçus déjà faits', body: 'La fabrication est en pause : plus de chasse, plus de nouveaux aperçus, plus de jugement de Miranda, donc presque plus aucun coût d\'IA. Chloé envoie le premier email aux prospects qui ont déjà un aperçu prêt, et je relance trois fois au plus, dans le même fil : le lien remis à J+3, une question simple à J+8 (« il vous plaît, ou je change quelque chose ? »), le dernier message à J+15. Personne n\'est relancé après une réponse ou un STOP. Quand un prospect ouvre vraiment son aperçu, tu es prévenu : c\'est le bon moment pour l\'appeler. Pour refabriquer : Gestion, Coûts et budget, « Fabriquer de nouveaux aperçus ».' }, { returning: false });
  }
  // version 22 (19 déc. 2026, Louis : « regarde tout ce qui s'est passé, comment ça a marché, si ça a vraiment marché,
  // sinon pourquoi ») : du 4 au 24 novembre, 51 entreprises contactées par email, toutes avec déjà un site, cinq réponses
  // négatives, aucune vente ; les vraies cibles (sans site, joignables au téléphone) n'ont jamais été appelées. La
  // prospection par email s'arrête (budget.email_prospection), ce qui attendait dans la file est annulé avec sa raison,
  // et la page Appels prend le relais (lib/appels.js)
  if (version > 0 && version < 22) {
    const b22 = await passerAuxAppels(db).catch(function (e) { return { erreur: e.message }; });
    await db.insert('hq_messages', { from_id: 'relanceur', to_id: 'louis', company_id: 'novalemo', kind: 'note', subject: 'Les appels remplacent les emails', body: 'Plus de premier email ni de relance : on écrivait à des entreprises qui avaient déjà un site. ' + (b22.annules || 0) + ' email(s) qui attendaient ta validation sont annulés. La page Appels classe les entreprises sans site, te dit quoi dire, prépare l\'aperçu à la demande et te prévient par email dès qu\'un prospect regarde son site. Pour rallumer les emails : Coûts et budget.' + (b22.erreur ? ' (Erreur : ' + b22.erreur + ')' : '') }, { returning: false });
  }
  if (version === 0) {
    await db.insert('hq_proposals', PROPOSALS.map(function (p) { return Object.assign({ avis: [], details: {} }, p); }), { returning: false });
    await db.insert('hq_messages', { from_id: 'systeme', to_id: null, company_id: 'groupe', kind: 'evenement', subject: 'Fondation du groupe LEXONOS', body: AGENTS.length + ' agents, ' + COMPANIES.filter(function (c) { return c.status === 'active'; }).length + ' entités actives, ' + PROPOSALS.length + ' projets d\'entreprises soumis à Louis. Les premiers passages démarrent.' }, { returning: false });
    if (!(await db.one('hq_config', { eq: { key: 'budget' } }))) await db.insert('hq_config', { key: 'budget', value: BUDGET_DEFAUT }, { returning: false });
  }
  await db.upsert('hq_config', { key: 'seed', value: { version: SEED_VERSION, le: nowIso() }, updated_at: nowIso() }, { onConflict: 'key' });
  return { seme: true, agents: lignes.length, entreprises: nouvellesC.length };
}

// la version 22 (voir semerVraiment) : la prospection par email coupée, la file d'attente annulée avec sa raison
async function passerAuxAppels(db) {
  const cur = await db.one('hq_config', { eq: { key: 'budget' } });
  const v = Object.assign({}, BUDGET_DEFAUT, (cur && cur.value) || {}, { email_prospection: false });
  await db.upsert('hq_config', { key: 'budget', value: v, updated_at: nowIso() }, { onConflict: 'key' });
  const attente = await db.select('hq_outbox', { select: 'id', in: { status: ['a_valider', 'pret'], kind: ['prospection', 'relance'] }, limit: 2000 });
  const ids = attente.map(function (r) { return r.id; });
  if (ids.length) await db.update('hq_outbox', { status: 'annule', error: 'les appels remplacent la prospection par email (19 déc. 2026)', updated_at: nowIso() }, { in: { id: ids } });
  return { annules: ids.length };
}

// la remise en ordre de la version 15 (voir semerVraiment) : rien n'est supprimé, tout est annulé ou corrigé avec sa raison
async function auditNovembre(db) {
  const Q = require('./qualite');
  const ND = require('./chasse/nd-moteur');
  const bilan = { prix: 0, emails: 0, audits: 0, doublons: 0, taches: 0 };
  // 1. la file : rien ne part avec un prix hors de la grille du jour
  const file = await db.select('hq_outbox', { select: 'id,lead_id,kind,subject,body', in: { status: ['pret', 'a_valider'], kind: ['prospection', 'relance'] }, limit: 2000 }).catch(function () { return []; });
  for (const o of file) {
    const hg = Q.horsGrille(String(o.subject || '') + '\n' + String(o.body || ''));
    if (!hg.length) continue;
    await db.update('hq_outbox', { status: 'annule', error: 'prix hors de la grille du jour (' + hg.join(' €, ') + ' €) : email rédigé avec une ancienne offre', updated_at: nowIso() }, { eq: { id: o.id } });
    if (o.kind === 'prospection' && o.lead_id) await db.update('hq_leads', { status: 'a_contacter', updated_at: nowIso() }, { eq: { id: o.lead_id, status: 'brouillon' } });
    bilan.prix++;
  }
  // 2. les adresses lues sur les sites, pour les prospects pas encore écrits
  const lus = await db.select('hq_leads', { select: 'id,email,phone,status', eq: { email_source: 'site' }, in: { status: ['nouveau', 'a_contacter', 'a_appeler', 'brouillon'] }, limit: 5000 }).catch(function () { return []; });
  for (const l of lus) {
    const avant = String(l.email || '').trim().toLowerCase();
    if (!avant) continue;
    const x = ND.nettoyerEmail(avant);
    if (x === avant) continue;
    const patch = { email: x || null, email_source: x ? 'site' : null, updated_at: nowIso() };
    if (!x && ['a_contacter', 'brouillon'].indexOf(l.status) >= 0) patch.status = l.phone ? 'a_appeler' : 'sans_contact';
    await db.update('hq_leads', patch, { eq: { id: l.id } });
    // ce qui attendait vers l'adresse mal lue ne part pas : le prospect revient à écrire (ou à appeler)
    await db.update('hq_outbox', { status: 'annule', error: 'adresse mal lue sur son site (' + avant + ')', updated_at: nowIso() }, { eq: { lead_id: l.id, to_email: avant, status: 'pret' } }).catch(function () { return null; });
    if (x && l.status === 'brouillon') await db.update('hq_leads', { status: 'a_contacter' }, { eq: { id: l.id, status: 'brouillon' } });
    bilan.emails++;
  }
  // 3. les nouveaux domaines qui ont déjà un site : l'audit de Marcus d'abord (jamais écrits, pas encore d'aperçu)
  const doms = await db.select('hq_leads', { select: 'id', eq: { source: 'domaines', site_state: 'site' }, in: { status: ['a_contacter', 'a_appeler'] }, is: { apercu_etat: null }, limit: 2000 }).catch(function () { return []; });
  if (doms.length) {
    const ecrits = new Set((await db.select('hq_outbox', { select: 'lead_id', in: { lead_id: doms.map(function (l) { return l.id; }) } }).catch(function () { return []; })).map(function (o) { return o.lead_id; }));
    for (const l of doms) {
      if (ecrits.has(l.id)) continue;
      await db.update('hq_leads', { status: 'nouveau', updated_at: nowIso() }, { eq: { id: l.id } });
      bilan.audits++;
    }
  }
  // 4. une entreprise, un prospect : ses autres fiches (agences au même site, même numéro) pas encore écrites sont écartées,
  // avec la raison ; ce qui les attendait dans la file est annulé
  const EN = require('./jobs/enrichir');
  const vivants = await db.select('hq_leads', { select: 'id,name,phone,website,email,status,site_id,apercu_etat', not_in: { status: ['ecarte'] }, limit: 5000 }).catch(function () { return []; });
  const ecritsP = new Set((await db.select('hq_outbox', { select: 'lead_id', eq: { kind: 'prospection', status: 'envoye' }, limit: 5000 }).catch(function () { return []; })).map(function (o) { return o.lead_id; }));
  const doubles = EN.doublons(vivants, ecritsP);
  for (const [id, d] of doubles) {
    const l = vivants.find(function (x) { return x.id === id; });
    await db.update('hq_leads', { status: d.stop ? 'stop' : 'ecarte', reason: String(d.raison).slice(0, 400), updated_at: nowIso() }, { eq: { id: id, status: l.status } });
    await db.update('hq_outbox', { status: 'annule', error: d.raison.slice(0, 300), updated_at: nowIso() }, { eq: { lead_id: id, status: 'pret' } }).catch(function () { return null; });
    bilan.doublons = (bilan.doublons || 0) + 1;
  }
  // 5. les tâches données à des automates : personne ne les lira jamais
  const jobs = await db.select('hq_agents', { select: 'id,name', eq: { kind: 'job' } }).catch(function () { return []; });
  if (jobs.length) {
    const ouvertes = await db.select('hq_tasks', { select: 'id,agent_id', eq: { status: 'a_faire' }, in: { agent_id: jobs.map(function (a) { return a.id; }) }, limit: 500 }).catch(function () { return []; });
    for (const t of ouvertes) {
      const a = jobs.find(function (x) { return x.id === t.agent_id; });
      await db.update('hq_tasks', { status: 'fait', result: 'Close par l\'audit : ' + ((a && a.name) || t.agent_id) + ' est un automate, il ne lit pas les tâches (son travail est fixé par son programme).', done_at: nowIso() }, { eq: { id: t.id } });
      bilan.taches++;
    }
  }
  return bilan;
}

// le 1er du mois prochain à 6 h, heure de Guadeloupe (UTC-4 toute l'année)
function premierDuMoisGP() {
  const j = require('./util').jourGP().split('-').map(Number);
  return Date.UTC(j[1] === 12 ? j[0] + 1 : j[0], j[1] === 12 ? 0 : j[1], 1, 10, 0, 0);
}
// le plafond du mois atteint : Louis le sait une fois par mois, avec ce qu'il peut faire
async function alerteMois(db, texte) {
  if (!db) return;
  const mois = require('./util').jourGP().slice(0, 7);
  const f = await db.one('hq_config', { eq: { key: 'alerte_mois' } }).catch(function () { return null; });
  if (f && f.value && f.value.mois === mois) return;
  await db.upsert('hq_config', { key: 'alerte_mois', value: { mois: mois, le: nowIso() }, updated_at: nowIso() }, { onConflict: 'key' });
  await db.insert('hq_messages', { from_id: 'controleur', to_id: 'louis', company_id: 'groupe', kind: 'note', subject: 'Plafond IA du mois atteint', body: texte + ' Plus aucun appel à Claude ne part jusqu\'au 1er : les emails déjà écrits continuent de partir, les réponses attendent. Pour reprendre avant, monte le plafond du mois dans Gestion, Coûts et budget.' }, { returning: false });
}

// le compte Anthropic refuse les appels (limite de dépense atteinte) : Louis le sait une fois par jour, avec ce qui marche
// encore sans IA et ce qu'il doit faire lui-même en attendant
async function alerteCompte(db, texte) {
  if (!db) return;
  const f = await db.one('hq_config', { eq: { key: 'alerte_compte' } }).catch(function () { return null; });
  if (f && f.value && Date.now() - Date.parse(f.value.le) < 22 * 3600000) return;
  await db.upsert('hq_config', { key: 'alerte_compte', value: { le: nowIso() }, updated_at: nowIso() }, { onConflict: 'key' });
  await db.insert('hq_messages', { from_id: 'controleur', to_id: 'louis', company_id: 'groupe', kind: 'alerte', subject: 'Claude ne répond plus : limite de dépense du compte Anthropic', body: court(String(texte || ''), 300) + '\n\nPlus aucun agent IA ne travaille : Emma ne répond plus aux prospects, Noé ne fabrique plus d\'aperçus, Miranda ne juge plus. Ce qui marche sans IA continue : ton message (premiers emails et relances), l\'envoi, la relève, « Modifier moi-même », les paiements et la mise en ligne. Chaque réponse d\'un prospect t\'arrive en alerte : réponds-lui toi-même en attendant. Pour reprendre : monte la limite de dépense du compte dans la console Anthropic ; la tour le voit d\'elle-même dans la demi-heure.' }, { returning: false });
}

// la remise en ordre de la version 19 (voir semerVraiment) : rien n'est supprimé, tout se rallume
async function recentrer(db) {
  const { agentsActifs } = require('./config');
  const actifs = agentsActifs();
  const bilan = { pauses: 0, plafond: null, boite: null };
  if (actifs) {
    const tous = await db.select('hq_agents', { select: 'id,status,kind' });
    for (const a of tous) {
      if (actifs.indexOf(a.id) >= 0 || a.kind === 'attente' || a.status === 'attente' || a.status === 'paused') continue;
      await db.update('hq_agents', { status: 'paused', current_task: 'En pause depuis le 9 nov. : seule la chaîne Novalemo travaille.', updated_at: nowIso() }, { eq: { id: a.id } });
      bilan.pauses++;
    }
  }
  await db.update('hq_agents', { model: 'smart', updated_at: nowIso() }, { eq: { id: 'critique' } });
  // les plafonds : 1 $ par jour et 25 $ par mois au plus (le jour était à 10 $, le mois n'existait pas), les parts des
  // autres entreprises retirées ; une valeur plus basse choisie par Louis est gardée
  const b = await db.one('hq_config', { eq: { key: 'budget' } });
  const v = Object.assign({}, BUDGET_DEFAUT, (b && b.value) || {});
  const borne = function (x, max) { const n = Number(x); return Number.isFinite(n) && n >= 0 && x !== '' && x !== null ? Math.min(n, max) : max; };
  v.jour_usd = borne(v.jour_usd, BUDGET_DEFAUT.jour_usd);
  v.mois_usd = borne(b && b.value ? b.value.mois_usd : undefined, BUDGET_DEFAUT.mois_usd);
  // le mois de la mise en route se compte à partir d'aujourd'hui : ce que l'ancienne tour a dépensé avant ne bloque pas
  // la nouvelle jusqu'au 1er
  v.mois_depuis = require('./util').jourGP();
  delete v.parts;
  await db.upsert('hq_config', { key: 'budget', value: v, updated_at: nowIso() }, { onConflict: 'key' });
  bilan.plafond = v.jour_usd; bilan.plafond_mois = v.mois_usd;
  garde.oublier();
  // la boîte en pause pour rebonds : recomptés sans les adresses devinées, elle reprend si c'est sain
  const BX = require('./jobs/boite');
  const e = await BX.lireEtat(db);
  if (e.pause && e.pause_auto) {
    const c = await BX.rebondsComptes(db, e.debut || '1970-01-01T00:00:00.000Z');
    if (c.envoyes < 15 || c.durs / Math.max(1, c.envoyes) <= 0.08) {
      await BX.ecrireEtat(db, { pause: false, pause_auto: false, raison: null, reprise_at: nowIso(), sante: null });
      bilan.boite = 'L\'envoi d\'emails reprend : sa pause venait de ' + (c.ignores || 'quelques') + ' vieilles adresses devinées du 4 novembre (interdites depuis), les adresses lues sur les sites n\'ont ' + (c.durs ? 'que ' + c.durs + ' rebond(s)' : 'aucun rebond') + '.';
    } else bilan.boite = 'L\'envoi d\'emails reste en pause : ' + c.durs + ' rebonds sur ' + c.envoyes + ' envois, même sans les adresses devinées.';
  }
  return bilan;
}

// la remise en route de la version 20 (voir semerVraiment) : rien n'est supprimé, tout est annulé avec sa raison
async function passerA99(db) {
  const bilan = { annules: 0, boite: null, rates: 0 };
  // 1. la file : l'ancien ton (critique du site, amende, 490 €) ne part plus ; le prospect revient « à contacter » et
  // Chloé lui écrit le message de Louis
  const file = await db.select('hq_outbox', { select: 'id,lead_id,kind', in: { status: ['pret', 'a_valider'], kind: ['prospection', 'relance'] }, limit: 2000 }).catch(function () { return []; });
  for (const o of file) {
    await db.update('hq_outbox', { status: 'annule', error: 'ancien message (avant le 12 nov.) : réécrit avec le message de Louis à 99 €', updated_at: nowIso() }, { eq: { id: o.id } });
    if (o.kind === 'prospection' && o.lead_id) await db.update('hq_leads', { status: 'a_contacter', updated_at: nowIso() }, { eq: { id: o.lead_id, status: 'brouillon' } });
    bilan.annules++;
  }
  // 1 bis. les aperçus « ratés » depuis le 12 nov. l'étaient parce que le compte Anthropic refusait tout (limite de dépense
  // atteinte) : ils repartent dans la file de Noé (une limite de dépense ne fait plus jamais rater un aperçu, voir la garde)
  const rates = await db.select('hq_leads', { select: 'id', eq: { apercu_etat: 'echec' }, gte: { updated_at: '2026-11-12T00:00:00Z' }, limit: 1000 }).catch(function () { return []; });
  for (const l of rates) await db.update('hq_leads', { apercu_etat: null, updated_at: nowIso() }, { eq: { id: l.id, apercu_etat: 'echec' } });
  bilan.rates = rates.length;
  // 2. l'envoi, coupé le 12 nov. pour que l'ancien message ne parte plus, reprend (le pilote automatique aussi) ; une pause
  // posée pour une autre raison reste
  const BX = require('./jobs/boite');
  const e = await BX.lireEtat(db);
  if (e.pause && /^Coupé par Claude le 12 nov\./.test(String(e.raison || ''))) {
    await BX.ecrireEtat(db, { pause: false, pause_auto: false, raison: null, reprise_at: nowIso() });
    const b = await db.one('hq_config', { eq: { key: 'budget' } });
    if (b && b.value && b.value.envoi_auto === false) await db.update('hq_config', { value: Object.assign({}, b.value, { envoi_auto: true }), updated_at: nowIso() }, { eq: { key: 'budget' } });
    bilan.boite = 'L\'envoi reprend, avec le nouveau message.';
  }
  // 3. le pôle écriture : les deux variantes écrites par l'IA sont retirées, le message de Louis (L) est celui qu'on mesure
  const E = require('./ecriture');
  const ec = await E.lire(db);
  const t = nowIso();
  (ec.variantes || []).forEach(function (v) { if (v.id !== 'L' && v.statut !== 'retiree') { v.statut = 'retiree'; v.retiree_le = t; } });
  if (!(ec.variantes || []).some(function (v) { return v.id === 'L'; })) (ec.variantes = ec.variantes || []).push({ id: 'L', nom: 'Le message de Louis (99 €)', consigne: 'Écrit par le code (lib/accroche.js), pas par l\'IA : ce que Louis a vu (avis Google, pas de site ou un site à rafraîchir), l\'aperçu fait d\'avance derrière « Voir votre site », tout modifiable en bas de la page, 99 € en une fois, fait avec l\'aide de l\'IA, Studio Novalem pour les gros projets.', statut: 'test', cree_le: t, par: 'louis' });
  ec.historique = (ec.historique || []).concat([{ le: t, par: 'louis', quoi: 'variantes A et B retirées, message de Louis (L) en place, offre à 99 €' }]).slice(-40);
  await E.ecrire(db, ec);
  // 4. Chloé et Yanis repartent tout de suite
  await BX.reveiller(db, 'redacteur', 1).catch(function () { return null; });
  await BX.reveiller(db, 'relanceur', 3).catch(function () { return null; });
  return bilan;
}

/* ── état du groupe ── */
async function charger(db) {
  const [cfgs, companies, agents, jour, passes] = await Promise.all([
    db.select('hq_config', { in: { key: ['budget'] } }),
    db.select('hq_companies', { order: 'floor_order.asc' }),
    db.select('hq_agents', { order: 'seat.asc' }),
    db.one('hq_daily', { eq: { day: jourGP() } }),
    db.select('hq_runs', { select: 'agent_id,cost_usd', gte: { started_at: minuitGP().toISOString() }, limit: 5000 }).catch(function () { return []; })
  ]);
  const b = cfgs.find(function (c) { return c.key === 'budget'; });
  const budget = Object.assign({}, BUDGET_DEFAUT, (b && b.value) || {});
  const env = {
    db: db, companies: companies, agents: agents, budget: budget,
    depense: Number((jour && jour.cost_usd) || 0), recherches: (jour && jour.searches) || 0, places: (jour && jour.places) || 0
  };
  // ce que chaque entreprise a dépensé aujourd'hui
  env.depenseSociete = {};
  passes.forEach(function (x) { const a = agents.find(function (y) { return y.id === x.agent_id; }); const co = (a && a.company_id) || 'groupe'; env.depenseSociete[co] = (env.depenseSociete[co] || 0) + (Number(x.cost_usd) || 0); });
  env.parts = Object.assign({}, PARTS, (budget && budget.parts) || {});
  // chaque entreprise dans sa part (Novalemo la plus grande) ; les derniers 10 % du jour restent à ceux qui répondent aux
  // prospects : un prospect qui écrit n'attend jamais le lendemain parce que la critique ou les vidéos ont tout pris
  env.peutDepenser = function (agent) {
    const plafond = Number(budget.jour_usd || 0);
    if (env.depense >= plafond) return false;
    if (!agent) return true;
    if (RESERVE_CLIENTS.indexOf(agent.id) >= 0) return true;
    if (env.depense >= 0.9 * plafond) return false;
    const part = env.parts[agent.company_id] !== undefined ? Number(env.parts[agent.company_id]) : PART_AUTRES;
    return (env.depenseSociete[agent.company_id] || 0) < part * plafond;
  };
  env.budgetEtat = { depense: env.depense, plafond: Number(budget.jour_usd || 0), envoi_auto: !!budget.envoi_auto };
  return env;
}

/* ── un agent a-t-il quelque chose d'utile à faire ? (sinon on ne paie pas) ── */
async function aDuTravail(db, agent, c) {
  if (c.neuf > 0) return { oui: true };
  const depuis = agent.last_run_at ? Date.now() - new Date(agent.last_run_at).getTime() : Infinity;
  if (RANG[agent.tier] >= 1) {
    if (!agent.last_run_at || depuis > 24 * 3600000 || agent.tier === 'rh') return { oui: true };
    return { oui: false, raison: 'Rien de neuf depuis mon dernier passage, je repasse plus tard.' };
  }
  if (agent.id === 'redacteur') {
    const q = { eq: { status: 'a_contacter' } };
    if (require('./sites/vercel').branche()) q.in = { apercu_etat: ['publie', 'echec'] };
    return (await db.count('hq_leads', q)) > 0 ? { oui: true } : { oui: false, raison: 'Aucun prospect prêt à contacter (les aperçus se fabriquent).' };
  }
  if (agent.id === 'relanceur') return (await db.count('hq_outbox', { eq: { status: 'envoye' }, lte: { sent_at: new Date(Date.now() - 4 * 86400000).toISOString() } })) > 0 ? { oui: true } : { oui: false, raison: 'Aucun email envoyé à relancer.' };
  if (agent.id === 'analyste') return (await db.count('hq_leads', {})) > 0 ? { oui: true } : { oui: false, raison: 'Pas encore de prospects à analyser.' };
  if (agent.id === 'reponses') return (await db.count('hq_inbox', { eq: { status: 'nouveau', kind: 'reponse' } })) > 0 ? { oui: true } : { oui: false, raison: 'Aucune réponse de prospect à traiter.' };
  // la responsable de l'écriture ne relit que s'il y a assez de messages partis depuis son dernier passage
  if (agent.id === 'plume') {
    const n = await db.count('hq_outbox', { eq: { status: 'envoye' }, in: { kind: ['prospection', 'relance', 'reponse'] }, gte: { sent_at: agent.last_run_at || '1970-01-01T00:00:00.000Z' } });
    return n >= 8 ? { oui: true } : { oui: false, raison: 'Pas assez de messages partis depuis mon dernier passage pour juger (' + n + ').' };
  }
  return { oui: true };
}

function limiterJson(x) {
  if (x == null) return null;
  try { const s = JSON.stringify(x); return s.length <= 20000 ? x : { tronque: true, extrait: s.slice(0, 20000) }; } catch (e) { return null; }
}

async function message(db, m) { await db.insert('hq_messages', Object.assign({ kind: 'rapport' }, m, { body: nettoie(court(m.body, 4000)) }), { returning: false }); }

/* ── le passage d'un agent ── */
// chaque passage a son compteur dans la garde : ce que ses appels à Claude ont réellement coûté, écrit en base au fil
// de l'eau (voir lib/garde.js) ; le journal du passage prend ce chiffre, jamais moins
async function tourAgent(env, agent) {
  const st = garde.contexte();
  return garde.executer(st, function () { return tourAgentDans(env, agent, st); });
}
// les chasseurs qui coûtent (recherches Google) ne cherchent plus quand la réserve de prospects à écrire est pleine : la
// boîte n'envoie que quelques emails par jour, 1 200 prospects en 5 jours ne servaient à rien
const CHASSEURS = ['chasse_maps', 'chasse_domaines'];
const RESERVE_PROSPECTS = 40;
async function reservePleine(db) {
  const n = await db.count('hq_leads', { in: { status: ['a_contacter', 'brouillon'] } }).catch(function () { return 0; });
  return n >= RESERVE_PROSPECTS ? n : 0;
}
async function tourAgentDans(env, agent, st) {
  const db = env.db;
  const t0 = new Date();
  const compteurs = { items: 0, leads: 0, emails: 0, messages: 0, places: 0 };
  await db.update('hq_agents', { status: 'working', current_task: 'Au travail', updated_at: t0.toISOString() }, { eq: { id: agent.id } });
  const res = { resume: '', cout: 0, usage: null, ok: true, log: null, modele: null, prochain: null, skip: false, produit: 0 };
  try {
    const pleine = CHASSEURS.indexOf(agent.id) >= 0 ? await reservePleine(db) : 0;
    if (pleine) {
      res.skip = true; res.resume = pleine + ' prospects attendent déjà leur email : je ne cherche pas plus, je repasse dans 6 h.'; res.prochain = 360;
    } else if (agent.kind === 'job') {
      const job = JOBS[agent.job];
      if (!job) throw new Error('travail inconnu : ' + agent.job);
      const r = await job.run({ db: db, agent: agent, agents: env.agents, budget: env.budget, limite: env.limite, compteurs: compteurs, peutDepenser: function () { return env.peutDepenser(agent); } });
      res.resume = r.resume; res.cout = r.cout || 0; res.usage = r.usage || null; res.modele = r.modele || null; res.prochain = r.prochain_min || null; res.log = r.detail || null; res.produit = r.produit || 0;
      if (r.erreur) res.ok = false;
      if ((r.produit > 0 || r.erreur) && agent.parent_id) {
        const det = r.detail && typeof r.detail === 'object' ? Object.keys(r.detail).map(function (k) { const v = r.detail[k]; return k + ' : ' + (Array.isArray(v) ? v.join(', ') : typeof v === 'object' && v ? JSON.stringify(v) : v); }).join('\n') : '';
        await message(db, { from_id: agent.id, to_id: agent.parent_id, company_id: agent.company_id, kind: r.erreur ? 'alerte' : 'rapport', subject: court(r.resume, 110), body: r.resume + (det ? '\n\n' + det : '') });
        compteurs.messages++;
      }
    } else if (agent.kind === 'llm') {
      if (!env.peutDepenser(agent)) {
        res.skip = true; res.resume = 'Budget IA du jour atteint : je reprends demain.';
        res.prochain = Math.max(30, Math.round((minuitGP(new Date(Date.now() + 86400000)).getTime() + 6 * 3600000 - Date.now()) / 60000));
      } else {
        const c = await construire(db, agent, env.agents, env.companies, env.budgetEtat);
        const travail = await aDuTravail(db, agent, c);
        if (!travail.oui) { res.skip = true; res.resume = travail.raison; }
        else {
          const ctxT = { db: db, agent: agent, agents: env.agents, company: env.companies.find(function (x) { return x.id === agent.company_id; }), budget: env.budget, compteurs: compteurs, lirePage: lirePage, peutDepenser: function () { return env.peutDepenser(agent); } };
          const restantes = Math.max(0, (env.budget.recherches_jour || 0) - env.recherches);
          const web = agent.stats && agent.stats.web ? Math.min(agent.stats.web, restantes) : 0;
          const r = await converse({
            tier: MODELS[agent.model] ? agent.model : 'fast', system: c.system, messages: [{ role: 'user', content: c.user }],
            tools: definitions(agent.tools || []), executors: executeurs(ctxT), webSearch: web > 0 ? { max_uses: web } : null,
            // ceux qui écrivent des emails par lots (Chloé, Yanis) ont la place d'écrire tout le lot d'un coup
            maxTokens: (agent.tools || []).indexOf('rediger_emails') >= 0 ? 7000 : agent.model === 'smart' ? 3000 : 2200, maxSteps: RANG[agent.tier] >= 3 ? 9 : 7, maxCout: agent.model === 'smart' ? 0.25 : 0.06
          });
          res.resume = nettoie((r.fin && r.fin.resume) || court(r.texte, 300) || 'Passage terminé.');
          res.prochain = r.fin && r.fin.prochain_passage_min;
          res.cout = r.cout + (compteurs.cout || 0); res.usage = r.usage; res.modele = r.model; res.log = r.log;
          res.produit = compteurs.items + compteurs.emails + compteurs.leads;
          env.recherches += r.usage.searches;
          if (c.lus.length) await db.update('hq_messages', { read_at: nowIso() }, { in: { id: c.lus } });
        }
      }
    }
  } catch (e) {
    if (e && e.budget && e.compte) {
      // le compte Anthropic à sa limite de dépense : pas une panne ; la garde laisse passer un appel d'essai toutes les
      // 30 minutes, l'agent repasse à ce moment-là ; Louis est prévenu une fois par jour, avec ce qui marche encore
      res.resume = 'Le compte Anthropic est à sa limite de dépense : je réessaie dans 30 minutes.';
      res.prochain = 30 + Math.floor(Math.random() * 10);
      await alerteCompte(env.db, e.message).catch(function () { return null; });
    } else if (e && e.budget && e.mois) {
      // le plafond du mois est atteint : toute la tour s'arrête jusqu'au 1er, Louis est prévenu une fois
      res.resume = 'Plafond IA du mois atteint : je reprends le 1er du mois.';
      res.prochain = Math.max(30, Math.round((premierDuMoisGP() - Date.now()) / 60000)); res.attenteMois = true;
      await alerteMois(env.db, e.message).catch(function () { return null; });
    } else if (e && e.budget) {
      // le plafond du jour est atteint en plein passage : pas une panne, l'agent reprend demain matin
      res.resume = 'Plafond IA du jour atteint : je reprends demain.';
      res.prochain = Math.max(30, Math.round((minuitGP(new Date(Date.now() + 86400000)).getTime() + 6 * 3600000 - Date.now()) / 60000));
    } else if (e && e.temps) {
      // plus le temps de finir avant la coupure de la fonction : repris au passage suivant, sans rien perdre
      res.resume = 'Plus le temps de finir ce passage : je reprends au suivant.';
      res.prochain = 15;
    } else {
      res.ok = false;
      res.resume = 'Erreur : ' + court(String(e.message || e), 300);
    }
  }
  const fin = new Date();
  // ce que ses appels à Claude ont réellement coûté, déjà écrit dans le compteur du jour par la garde : c'est ce chiffre
  // que le journal garde (l'estimation du passage lui-même pouvait oublier un appel)
  const coutApi = st.cout || 0;
  if (coutApi > 0 || !res.cout) res.cout = coutApi;
  if (res.skip && res.cout > 0) res.skip = false;
  env.depense += res.cout || 0;
  if (res.cout) env.depenseSociete[agent.company_id || 'groupe'] = (env.depenseSociete[agent.company_id || 'groupe'] || 0) + res.cout;
  env.budgetEtat.depense = env.depense;
  if (!res.skip) {
    await db.insert('hq_runs', {
      agent_id: agent.id, started_at: t0.toISOString(), ended_at: fin.toISOString(), model: res.modele, ok: res.ok,
      tokens_in: res.usage ? res.usage.in + res.usage.cacheWrite + res.usage.cacheRead : 0, tokens_out: res.usage ? res.usage.out : 0, cache_read: res.usage ? res.usage.cacheRead : 0,
      searches: res.usage ? res.usage.searches : 0, cost_usd: Math.round((res.cout || 0) * 100000) / 100000, summary: court(res.resume, 500), log: limiterJson(res.log)
    }, { returning: false }).catch(function () { /* journal best-effort */ });
  }
  // le coût est déjà au compteur du jour (la garde l'écrit appel par appel) : ici, les passages et les compteurs seulement
  await db.rpc('hq_bump', { p_day: jourGP(), p_cost: 0, p_runs: res.skip ? 0 : 1, p_searches: 0, p_places: compteurs.places, p_leads: compteurs.leads, p_emails: compteurs.emails, p_items: compteurs.items }).catch(function () {});
  // une semaine au plus entre deux passages, sauf l'attente du 1er du mois quand son plafond est atteint
  let dans = res.prochain ? Math.max(10, Math.min(res.attenteMois ? 44640 : 10080, Number(res.prochain))) : (agent.cadence_min || 1440);
  if (!res.ok) dans = Math.min(dans, 90);
  const stats = Object.assign({}, agent.stats || {});
  if (!res.skip) { stats.runs = (stats.runs || 0) + 1; stats.cout = Math.round(((stats.cout || 0) + (res.cout || 0)) * 10000) / 10000; stats.produit = (stats.produit || 0) + (res.produit || 0); }
  // un passage arrivé au bout : le compteur des passages coupés repart de zéro
  if (stats.plantages) stats.plantages = 0;
  const patch = { status: res.ok ? 'idle' : 'error', current_task: court(res.resume, 400), next_run_at: new Date(Date.now() + dans * 60000).toISOString(), stats: stats, updated_at: nowIso() };
  if (!res.skip) patch.last_run_at = fin.toISOString();
  await db.update('hq_agents', patch, { eq: { id: agent.id } });
  Object.assign(agent, patch);
  return { id: agent.id, nom: agent.name, resume: res.resume, cout: res.cout || 0, ok: res.ok, saute: res.skip };
}

/* ── un cycle ── */
function estDu(a, maintenant) {
  if (a.kind === 'attente' || a.status === 'paused' || a.status === 'attente') return false;
  if (a.status === 'working') return a.updated_at && (Date.now() - new Date(a.updated_at).getTime()) > 15 * 60000; // passage planté
  return a.next_run_at && new Date(a.next_run_at).getTime() <= maintenant;
}

// Verrous à jeton (le jeton empêche d'effacer le verrou d'un autre) ; base sans la nouvelle signature : ancien appel
async function verrouiller(db, nom, secondes, jeton) {
  try { return await db.rpc('hq_lock', { p_name: nom, p_seconds: secondes, p_owner: jeton }); }
  catch (e) { if (/function|hq_lock/i.test(String(e.message))) return db.rpc('hq_lock', { p_name: nom, p_seconds: secondes }); throw e; }
}
async function deverrouiller(db, nom, jeton) {
  try { await db.rpc('hq_unlock', { p_name: nom, p_owner: jeton }); }
  catch (e) { await db.rpc('hq_unlock', { p_name: nom }).catch(function () {}); }
}

async function cycle(opts) {
  opts = opts || {};
  // l'échéance du passage, pour la garde : aucun appel à Claude ne démarre s'il ne peut pas finir avant la coupure
  const ech = Date.now() + ((opts.secondes || CYCLE_SECONDES) + ECHEANCE_MARGE_S) * 1000;
  return garde.executer(garde.contexte({ echeance: ech }), function () { return cycleDans(opts); });
}
async function cycleDans(opts) {
  const db = opts.db || open();
  if (!db) return { ok: false, demo: true, raison: 'Base non branchée (HQ_SUPABASE_KEY absente).' };
  const t0 = Date.now();
  const limite = t0 + (opts.secondes || CYCLE_SECONDES) * 1000;
  // verrou plus long que la limite de la fonction (300 s), à jeton : un passage arrêté le libère en expirant, un passage
  // en retard n'efface jamais celui d'un autre
  // le passage express de WhatsApp a son propre verrou : il ne bloque jamais le cycle des 15 minutes (ni l'inverse)
  const nomVerrou = opts.verrou || 'cycle';
  const jeton = require('crypto').randomBytes(8).toString('hex');
  const verrou = await verrouiller(db, nomVerrou, Math.max(320, (opts.secondes || CYCLE_SECONDES) + 70), jeton);
  if (!verrou) return { ok: true, occupe: true, raison: 'Un passage est déjà en cours.' };
  const passages = [];
  let envoi = null, seme = null, releve = null;
  try {
    seme = await semer(db);
    const env = await charger(db);
    env.limite = limite;
    const maintenant = Date.now();
    // seule la chaîne Novalemo travaille (config.ACTIFS) : les autres ne passent pas, même lancés à la main
    const actifs = agentsActifs();
    // (14 nov. 2026) fabrication coupée (budget.fabrication) : la chasse et les aperçus ne passent plus, on relance ceux
    // qui sont déjà faits ; l'envoi, les réponses, les paiements et la mise en ligne continuent
    const fabrique = env.budget.fabrication !== false;
    // (19 déc. 2026) un aperçu demandé depuis un appel (lib/appels.js) se fabrique même fabrication coupée : Noé passe,
    // pour les aperçus demandés seulement (lib/jobs/demo.js), ni chasse, ni jugement
    const demandes = fabrique ? 0 : await db.count('hq_leads', { eq: { apercu_etat: 'demande' } }).catch(function () { return 0; });
    const autorise = function (a) { return (!actifs || actifs.indexOf(a.id) >= 0) && (fabrique || FABRICATION.indexOf(a.id) < 0 || (a.id === 'demo' && demandes > 0)); };
    // un agent resté « au travail » depuis plus de 15 minutes a été coupé par Vercel en plein passage (payé, perdu) :
    // compté ; coupé deux fois de suite, il est mis en pause et Louis est prévenu (Oscar, le 8 nov. : relancé toutes les
    // 30 minutes pendant deux jours, coupé à chaque fois, 20 $ par jour que la tour ne voyait pas)
    for (const a of env.agents.filter(function (x) { return x.status === 'working' && autorise(x) && x.updated_at && maintenant - new Date(x.updated_at).getTime() > 15 * 60000; })) {
      const stats = Object.assign({}, a.stats || {}, { plantages: ((a.stats && a.stats.plantages) || 0) + 1 });
      if (stats.plantages >= 2) {
        await db.update('hq_agents', { status: 'paused', current_task: 'Mis en pause : coupé deux fois de suite en plein passage (trop long pour la fonction).', stats: stats, updated_at: nowIso() }, { eq: { id: a.id } });
        await message(db, { from_id: 'controleur', to_id: 'louis', company_id: a.company_id || 'groupe', kind: 'alerte', subject: a.name + ' mis en pause : passage trop long', body: a.name + ' a été coupé deux fois de suite par la limite de 5 minutes de la fonction, en plein travail. Chaque coupure est payée sans rien produire, je l\'ai donc mis en pause. Dis-le à Claude pour qu\'il raccourcisse son travail.' }).catch(function () { return null; });
        Object.assign(a, { status: 'paused', stats: stats });
      } else {
        // remis au repos et dû tout de suite : il repasse dans ce cycle ou le suivant, et n'est recompté que s'il est de
        // nouveau coupé (pas parce que le cycle n'a pas eu le temps de le reprendre)
        const dus = { status: 'idle', next_run_at: nowIso(), stats: stats, updated_at: nowIso() };
        await db.update('hq_agents', dus, { eq: { id: a.id } });
        Object.assign(a, dus);
      }
    }
    let file;
    if (opts.agentId) file = env.agents.filter(function (a) { return a.id === opts.agentId && a.kind !== 'attente' && autorise(a) && a.status !== 'paused'; });
    else file = env.agents.filter(function (a) { return autorise(a) && estDu(a, opts.manuel ? maintenant + 30 * 60000 : maintenant); }).sort(function (x, y) {
      const jx = x.kind === 'job' ? -1 : 0, jy = y.kind === 'job' ? -1 : 0;
      return (jx - jy) || (RANG[x.tier] - RANG[y.tier]) || (new Date(x.next_run_at || 0) - new Date(y.next_run_at || 0));
    });
    let k = 0;
    async function ouvrier() {
      while (k < file.length) {
        const a = file[k++];
        const marge = a.kind === 'job' ? 45000 : 80000;
        if (Date.now() > limite - marge) break;
        // Emma peut tourner dans les deux passages (15 minutes et WhatsApp) : jamais deux fois en même temps
        if (EXCLUSIFS.indexOf(a.id) >= 0) {
          const ja = require('crypto').randomBytes(8).toString('hex');
          if (!(await verrouiller(db, 'agent:' + a.id, Math.max(120, Math.round((limite - Date.now()) / 1000) + 60), ja))) continue;
          try { passages.push(await tourAgent(env, a)); } finally { await deverrouiller(db, 'agent:' + a.id, ja); }
          continue;
        }
        passages.push(await tourAgent(env, a));
      }
    }
    await Promise.all(Array(Math.min(AGENTS_EN_PARALLELE, Math.max(1, file.length))).fill(0).map(ouvrier));
    if (!opts.agentId && Date.now() < limite - 40000) {
      try { releve = await BOITE.releve({ db: db }); } catch (e) { releve = { resume: 'Erreur de relève : ' + e.message }; }
      try { const wa = await require('./jobs/whatsapp').releve({ db: db }); if (wa.nouveaux) releve = Object.assign({}, releve, { whatsapp: wa.resume }); } catch (e) { /* WhatsApp indisponible : relevé au prochain passage */ }
      try { envoi = await ENVOI.run({ db: db, budget: env.budget, limite: limite }); } catch (e) { envoi = { resume: 'Erreur d\'envoi : ' + e.message }; }
      // (19 déc. 2026) le point du matin des appels, par email à Louis, les jours ouvrés (une fois par jour)
      try { await require('./appels').pointDuMatin(db); } catch (e) { /* il repasse au prochain cycle */ }
    }
    return { ok: true, seme: seme, passages: passages, depense_jour: Math.round(env.depense * 1000) / 1000, releve: releve, envoi: envoi, duree_s: Math.round((Date.now() - t0) / 1000) };
  } finally {
    await deverrouiller(db, nomVerrou, jeton);
  }
}
const EXCLUSIFS = ['reponses'];
// la raison écrite sur les agents de la fabrication mis en pause à la main le 14 nov. 2026 (avant la migration 21)
const PAUSE_RELANCE = 'Mode relance (14 nov.) : fabrication en pause, on relance les aperçus déjà faits.';

module.exports = { cycle, semer, charger, tourAgent, aDuTravail, estDu, sieges, JOBS, verrouiller, deverrouiller, PARTS, PART_AUTRES, RESERVE_CLIENTS, PAUSE_RELANCE };
