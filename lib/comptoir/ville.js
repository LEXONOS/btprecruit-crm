// Le Comptoir dans la ville de la tour : une entreprise de plus, avec ses vingt-quatre agents à leur bureau. Ce que la
// ville montre est vrai : un agent est « au travail » quand une de ses missions tourne sur une boutique, « en alerte »
// quand elle s'est arrêtée, « attend » quand l'équipe patiente (budget, Claude occupé), et ceux qui arrivent bientôt
// sont des fantômes qui attendent leur outil. Cliquer sur le bâtiment ou un agent ouvre sa fiche, avec le lien vers
// le Comptoir. Rien ici ne fait travailler l'équipe : c'est une vitrine de l'activité, lue à chaque tour de la tour.
'use strict';
const K = require('./index');

const ID = 'comptoir';
const COMPANY = { id: ID, name: 'Le Comptoir', tagline: 'La machine à boutiques : du produit gagnant à la pub, une équipe de 25 spécialistes', kind: 'entreprise', status: 'active', color: '#F59E0B', floor_order: 4, comptoir: true,
  mission: 'Trouver des produits qui se vendent (radar d\'Inès), comparer les fournisseurs, étudier le marché et les concurrents, construire une marque de niche (plateforme, nom, charte, logo, photos), écrire la boutique et ses guides SEO, la mettre en ligne, préparer Google Ads, Meta et TikTok, et rendre compte. Ouvre le Comptoir pour tout piloter.' };
// l'ordre des bureaux : la direction, puis chaque pôle dans l'ordre de la chaîne
const ORDRE = ['margaux', 'ines', 'jade', 'nils', 'sami', 'camille', 'victor', 'chloe', 'ava', 'oscar', 'lena', 'arthur', 'salome', 'clemence', 'elise', 'iris', 'sofia', 'basile', 'jeanne', 'hugo', 'rose', 'theo', 'max', 'zoe', 'kenza', 'yann', 'alma'];
const CHEF = { etudes: 'camille', produit: 'ava', marque: 'lena', contenu: 'sofia', qualite: 'rose', lancement: 'theo', croissance: 'max', direction: null, chasse: 'margaux' };
const agentId = (k) => 'cpt_' + k;

function missionsDe(k) { return K.ETAPES.filter((e) => e.agent === k); }
// L'état de l'entreprise : l'entreprise, ses agents (avec leur état réel), ses chiffres
async function etat(db) {
  const [bs, idees, cmd] = await Promise.all([
    db.select('hq_boutiques', { not_in: { statut: ['archivee'] }, order: ['updated_at.desc'], limit: 200, select: 'id,nom,statut,etape,chaine,cout_usd,updated_at,reglages,publie_le,videos,modele3d,rushes,reseaux' }).catch(() => []),
    db.select('hq_comptoir_idees', { in: { statut: ['attente', 'en_cours'] }, limit: 10, select: 'id,statut,demande,updated_at' }).catch(() => []),
    db.select('hq_commandes', { gte: { created_at: new Date(Date.now() - 30 * 86400000).toISOString() }, select: 'montant,statut,test,boutique_id,appro', limit: 2000 }).catch(() => [])
  ]);
  // les conversations du service client qui attendent (Alma) : à trier, ou triées et en attente de l'envoi par Louis
  const fils = await db.select('hq_comptoir_messages', { eq: { statut: 'nouveau' }, is: { fil: null }, select: 'id,boutique_id,sav', limit: 200 }).catch(() => []);
  const travaux = {}, alertes = {}, attentes = {};
  const frais = (x) => x && x.depuis && Date.now() - Date.parse(x.depuis) < 6 * 60000;
  bs.forEach((b) => {
    const ch = b.chaine || {};
    K.ETAPES.forEach((e) => {
      const x = ch[e.id];
      if (!x || e.bientot || e.service) return;
      const lien = { boutique: b.id, nom: b.nom || 'Nouvelle boutique', mission: e.nom };
      if (x.etat === 'en_cours' && (frais(x) || e.id === 'mise_en_ligne')) (travaux[e.agent] = travaux[e.agent] || []).push(lien);
      else if ((x.etat === 'erreur' || x.etat === 'bloque') && (K.prochaine(b) === e.id || b.etape === e.id)) (alertes[e.agent] = alertes[e.agent] || []).push(Object.assign(lien, { erreur: x.erreur }));
      else if (x.etat === 'attente' && x.attente_jusqu && K.prochaine(b) === e.id) (attentes[e.agent] = attentes[e.agent] || []).push(lien);
    });
    // Kenza prépare ou monte les pubs vidéo ; Élise refait un modèle 3D hors de la chaîne
    const tv = (b.videos || {}).tournage || {};
    const lienV = { boutique: b.id, nom: b.nom || 'Nouvelle boutique', mission: tv.etat === 'montage' ? 'Montage des pubs vidéo' : 'Voix et musique des pubs vidéo' };
    if (['modele', 'usine', 'verifier'].indexOf((b.modele3d || {}).etat) >= 0 && K.prochaine(b) !== 'rendus') (travaux.elise = travaux.elise || []).push({ boutique: b.id, nom: b.nom || 'Nouvelle boutique', mission: 'Le studio 3D' });
    if (tv.etat === 'tournage' || tv.etat === 'montage') (travaux.kenza = travaux.kenza || []).push(lienV);
    else if (tv.etat === 'erreur') (alertes.kenza = alertes.kenza || []).push(Object.assign(lienV, { erreur: tv.erreur }));
    // Yann publie : un envoi en route, une publication qui attend son heure, ou la dernière qui a raté
    const posts = Array.isArray((b.reseaux || {}).posts) ? b.reseaux.posts : [];
    const lienR = { boutique: b.id, nom: b.nom || 'Nouvelle boutique', mission: 'Publication sur les réseaux' };
    if (posts.some((p) => p.etat === 'envoi')) (travaux.yann = travaux.yann || []).push(lienR);
    else if (K.publicationRatee(b)) (alertes.yann = alertes.yann || []).push(Object.assign({}, lienR, { erreur: K.publicationRatee(b).erreur }));
    else if (posts.some((p) => p.etat === 'programmee')) (attentes.yann = attentes.yann || []).push(Object.assign({}, lienR, { mission: 'l\'heure de publication' }));
    // Kenza dérushe les vraies vidéos du produit (à l'usine, puis son regard)
    const clips = ((b.rushes || {}).clips || []);
    if (clips.some((x) => x.etat === 'usine' || x.etat === 'regard' || x.etat === 'depose')) (travaux.kenza = travaux.kenza || []).push({ boutique: b.id, nom: b.nom || 'Nouvelle boutique', mission: 'Dérushage des vraies vidéos' });
  });
  fils.forEach((f) => {
    const bq = bs.find((x) => x.id === f.boutique_id);
    if (!bq) return;
    const lien = { boutique: bq.id, nom: bq.nom || 'Nouvelle boutique', mission: 'Service client' };
    if (f.sav && f.sav.analyse_le) (attentes.alma = attentes.alma || []).push(Object.assign({}, lien, { mission: 'ta réponse à un client' }));
    else (travaux.alma = travaux.alma || []).push(lien);
  });
  // Sami : une commande fournisseur en cours de création ou de paiement (au travail), ou des commandes payées par les
  // clients qui attendent le clic de Louis
  const enAttente = new Map();
  cmd.forEach((x) => {
    const bq = bs.find((y) => y.id === x.boutique_id), ap = x.appro || {};
    if (!bq || ['payee', 'preparation'].indexOf(x.statut) < 0 || ['payee', 'expediee', 'livree', 'commandee'].indexOf(ap.etat) >= 0) return;
    const lien = { boutique: bq.id, nom: bq.nom || 'Nouvelle boutique', mission: 'Commande fournisseur' };
    if (ap.etat === 'creation' || ap.etat === 'paiement') (travaux.sami = travaux.sami || []).push(lien);
    else enAttente.set(bq.id, lien);
  });
  enAttente.forEach((lien) => (attentes.sami = attentes.sami || []).push(Object.assign({}, lien, { mission: 'ton clic pour commander chez le fournisseur' })));
  idees.forEach((i) => { if (i.statut === 'en_cours' && Date.now() - Date.parse(i.updated_at) < 6 * 60000) (travaux.ines = travaux.ines || []).push({ radar: i.id, nom: 'Radar', mission: 'Chasse aux produits' + ((i.demande || {}).theme ? ' : ' + i.demande.theme : '') }); });
  const agents = ORDRE.filter((k) => K.EQUIPE[k]).map((k, seat) => {
    const p = K.EQUIPE[k], ms = missionsDe(k), bientot = ms.length > 0 && ms.every((e) => e.bientot);
    const t = travaux[k] || [], a = alertes[k] || [], w = attentes[k] || [];
    const statut = bientot ? 'attente' : t.length ? 'working' : a.length ? 'error' : w.length ? 'waiting' : 'idle';
    const chef = k === 'margaux' ? 'pdg' : agentId(CHEF[p.pole] && CHEF[p.pole] !== k ? CHEF[p.pole] : 'margaux');
    const tache = t.length ? t[0].mission + ' : ' + t[0].nom + (t.length > 1 ? ' (+' + (t.length - 1) + ')' : '') : a.length ? 'Arrêté sur ' + a[0].nom + ' : ' + (a[0].erreur || a[0].mission) : w.length ? 'Attend pour ' + w[0].nom + ' (' + w[0].mission + ')' : null;
    return { id: agentId(k), company_id: ID, parent_id: chef, name: p.prenom, title: p.metier, tier: k === 'margaux' ? 'dg' : CHEF[p.pole] === k ? 'directeur' : 'agent', kind: bientot ? 'attente' : 'comptoir', model: null,
      status: statut, current_task: tache, waiting_for: bientot ? (ms[0].fait + ' Arrive dans une prochaine mission du Comptoir.') : null, seat, comptoir: true, boutique: (t[0] || a[0] || w[0] || {}).boutique || null,
      mission: ms.map((e) => e.nom + ' : ' + e.fait).join(' ') || (k === 'ines' ? 'Chasse aux produits gagnants : tendances, preuves de traction, niche, chiffres calculés, score sur 100.' : k === 'jade' ? 'Niches cachées : des communautés passionnées que personne ne sert bien, leurs mots, leurs lieux, et les produits qui leur manquent.' : ''), stats: {}, cadence_min: 0 };
  });
  const reelles = cmd.filter((x) => !x.test && ['remboursee', 'annulee'].indexOf(x.statut) < 0);
  const resume = {
    boutiques: bs.length, fabrication: bs.filter((b) => b.statut === 'fabrication').length, en_ligne: bs.filter((b) => b.statut === 'en_ligne').length, ventes_ouvertes: bs.filter((b) => b.statut === 'en_ligne' && (b.reglages || {}).ventes).length,
    ventes_30j: Math.round(reelles.reduce((s, x) => s + Number(x.montant || 0), 0) * 100) / 100, commandes_30j: reelles.length, cout_ia_usd: Math.round(bs.reduce((s, b) => s + Number(b.cout_usd || 0), 0) * 100) / 100,
    au_travail: agents.filter((a) => a.status === 'working').length, alertes: agents.filter((a) => a.status === 'error').length, radar: idees.length,
    liste: bs.slice(0, 12).map((b) => { const m = K.prochaine(b); const e = m && K.PAR_ETAPE[m]; return { id: b.id, nom: b.nom || 'Nouvelle boutique', statut: b.statut, mission: e ? e.nom : null, agent: e ? (K.EQUIPE[e.agent] || {}).prenom : null, etat: m ? ((b.chaine || {})[m] || {}).etat || 'attente' : null, avancement: K.avancement(b) }; })
  };
  return { company: Object.assign({}, COMPANY), agents, resume };
}
async function ficheAgent(db, id) {
  const k = String(id || '').replace(/^cpt_/, '');
  if (!K.EQUIPE[k]) return null;
  const e = await etat(db);
  const a = e.agents.find((x) => x.id === id);
  return { comptoir: true, agent: Object.assign({}, a, { playbook: 'Les règles de son métier sont écrites dans le Comptoir (lib/comptoir/equipe) : il cherche, il cite ses sources, et les chiffres viennent des calculs de la tour.', charter: a.mission }), savoir: [], runs: [], messages: [], taches: [], evaluations: [] };
}
async function ficheEntreprise(db) {
  const e = await etat(db);
  return { comptoir: e.resume, company: e.company, stats: null, livrables: [] };
}

module.exports = { etat, ficheAgent, ficheEntreprise, ID, COMPANY, ORDRE };
