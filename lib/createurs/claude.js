// Claude avec la clé de la créatrice : chaque appel est payé par elle, dans le budget du jour qu'elle a choisi.
// Avant l'appel, son prix maximum (tout ce qu'il peut lire et écrire) est réservé sur sa dépense du jour, en une seule
// instruction en base : si son budget n'y suffit pas, l'appel n'a pas lieu. Après l'appel, la réservation est ramenée au
// prix réel. Les erreurs sont dites simplement : clé refusée, plus de crédit, budget du jour atteint, Claude surchargé.
'use strict';
const { AsyncLocalStorage } = require('async_hooks');
const { MODELS, WEB_SEARCH_USD } = require('../config');
const { relire, lireFlux } = require('../claude');
const SEC = require('./secret');
const C = require('./index');
const { court } = require('../util');

const API = 'https://api.anthropic.com/v1';
let FORCE = null;
function forcer(f) { FORCE = f; }
// l'heure à laquelle la fonction Vercel en cours sera coupée, propre à chaque requête du studio : un appel qui ne peut
// plus finir avant n'est pas lancé, une réponse en cours est attendue jusque-là au plus
const TEMPS = new AsyncLocalStorage();
function avecEcheance(t, f) { return TEMPS.run({ fin: t }, f); }
// le temps qu'il reste à la requête en cours avant la coupure de la fonction (4 minutes hors d'une requête du studio)
function resteTemps() { const st = TEMPS.getStore(); return st && st.fin ? st.fin - Date.now() : 240000; }
// Ce que Claude a coûté pendant un travail, réussi ou non : chaque réponse payée s'ajoute au compteur du travail en cours
// (une mission du Comptoir). Une mission qui échoue après une réponse payée garde ainsi son vrai coût.
const DEPENSE = new AsyncLocalStorage();
function avecDepense(compteur, f) { return DEPENSE.run(compteur, f); }
function depenser(x) { const d = DEPENSE.getStore(); if (d && x > 0) d.total = Math.round(((Number(d.total) || 0) + x) * 1e6) / 1e6; }
const TEMPS_MIN = 30000;     // moins de 30 secondes devant soi : on n'appelle pas, le passage suivant reprend
const DELAI_MAX = 210000;    // une réponse attendue 3 min 30 au plus
const SILENCE = 60000;       // une réponse qui ne dit plus rien pendant une minute est abandonnée
// La place d'une réponse. Sonnet 5.5 et Opus 5.5 réfléchissent d'office avant de répondre, et cette réflexion compte dans
// max_tokens même quand elle n'est pas rendue : un plafond taillé sur la seule réponse (3 500 jetons pour une stratégie
// SEO) est mangé par la réflexion et la réponse arrive coupée en plein outil. Chaque appelant donne donc la taille de sa
// RÉPONSE, et l'appel y ajoute la place de la réflexion. Un plafond n'est pas une dépense : seuls les jetons écrits se paient.
const MARGE_REFLEXION = 10000;
const JETONS_MAX = 32000;    // le plafond de la reprise d'une réponse coupée par la longueur
// Le temps qu'il faut devant soi pour lancer un appel : une réponse qui n'a pas le temps de finir avant la coupure de la
// fonction est payée et perdue. Compté sur la taille de la réponse attendue (environ 110 jetons par seconde, réflexion
// comprise), entre 30 secondes et 95 (la chaîne du Comptoir lance une mission tant qu'il lui reste 100 secondes).
function tempsPour(reponse) { return Math.max(TEMPS_MIN, Math.min(95000, Math.round(((Number(reponse) || 3000) + 3000) / 110) * 1000)); }

// le modèle de chaque usage, selon la qualité qu'elle a choisie
// (discuter : la conversation avec son équipe, le petit modèle sauf en premium)
const TIERS = {
  eco: { idees: 'fast', ecrire: 'fast', juger: 'fast', adapter: 'fast', discuter: 'fast' },
  equilibre: { idees: 'smart', ecrire: 'smart', juger: 'fast', adapter: 'smart', discuter: 'fast' },
  premium: { idees: 'smart', ecrire: 'genius', juger: 'smart', adapter: 'smart', discuter: 'smart' }
};
function modele(createur, usage) {
  const q = C.reglagesDe(createur).qualite;
  const tier = (TIERS[q] || TIERS.equilibre)[usage] || 'fast';
  return Object.assign({ tier }, MODELS[tier]);
}

class ErreurStudio extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const MESSAGES = {
  cle_absente: 'Ta clé Claude n\'est pas branchée : Réglages, Connexions.',
  cle_illisible: 'Ta clé Claude doit être recollée (le coffre de la tour a changé) : Réglages, Connexions.',
  cle_refusee: 'Claude refuse ta clé (supprimée, expirée ou mal copiée) : recolle-la dans Réglages, Connexions.',
  cle_espace: 'Ta clé Claude n\'est liée à aucun espace de travail : recolle-la dans Réglages, Connexions, le studio le trouvera tout seul.',
  credit: 'Ton compte Claude n\'a plus de crédit (ou a atteint sa limite de dépense) : ajoute du crédit sur platform.claude.com, puis relance.',
  budget: 'Ton budget du jour est atteint : l\'équipe reprend demain, ou monte ton budget dans Réglages.',
  surcharge: 'Claude est surchargé en ce moment : l\'équipe réessaie toute seule dans quelques minutes.'
};
function erreur(code, detail) { return new ErreurStudio(code, MESSAGES[code] + (detail ? ' (' + court(detail, 160) + ')' : '')); }

function cle(createur) {
  const b = (createur.secrets || {}).claude;
  if (!b) throw erreur('cle_absente');
  const k = SEC.dechiffrer(b, 'claude:' + createur.id);
  if (!k) throw erreur('cle_illisible');
  return k;
}
// l'espace de travail de sa clé : les clés personnelles qui ne sont pas liées à un espace doivent le nommer à chaque
// demande (en-tête anthropic-workspace-id) ; le studio l'a trouvé au moment où elle a collé sa clé
const ESPACE_VALIDE = /^[A-Za-z0-9_-]{3,80}$/;
function espaceDe(createur) { const e = ((createur.secrets || {}).claude || {}).espace; return ESPACE_VALIDE.test(String(e || '')) ? e : null; }
// les clés qui ne passent qu'en « Authorization: Bearer » (le studio l'a vu au moment où elle l'a collée)
const porteurDe = (createur) => !!((createur.secrets || {}).claude || {}).porteur;
const SANS_ESPACE = /anthropic-workspace-id|not scoped to a workspace/i;

const tokens = (x) => Math.ceil(JSON.stringify(x == null ? '' : x).length / 3.2);
function prixMax(m, body, recherches) {
  // une image jointe : environ 1 600 jetons lus (son adresse ne dit rien de sa taille)
  const nImages = (body.messages || []).reduce((a, x) => a + (Array.isArray(x.content) ? x.content.filter((b) => b && b.type === 'image').length : 0), 0);
  const entree = tokens(body.system) + tokens(body.messages) + tokens(body.tools || []) + nImages * 1600;
  // les recherches web ramènent des pages entières : environ 8 000 jetons lus par recherche
  return ((entree + recherches * 8000) * m.in + body.max_tokens * m.out) / 1e6 + recherches * WEB_SEARCH_USD;
}
function prixReel(m, u) {
  u = u || {};
  const s = (u.server_tool_use && u.server_tool_use.web_search_requests) || 0;
  return ((u.input_tokens || 0) * m.in + (u.output_tokens || 0) * m.out + (u.cache_creation_input_tokens || 0) * m.cacheWrite + (u.cache_read_input_tokens || 0) * m.cacheRead) / 1e6 + s * WEB_SEARCH_USD;
}

// réserve (delta > 0, refusé au-delà du plafond) ou rend (delta < 0) sur sa dépense du jour
async function compter(db, createur, delta, plafond) {
  const jour = C.jourDe(createur);
  const r = await db.rpc('hq_crea_cout', { p_id: createur.id, p_jour: jour, p_mois: jour.slice(0, 7), p_delta: Math.round(delta * 1e6) / 1e6, p_plafond: plafond == null ? null : plafond });
  return r || { ok: false };
}

// une moitié d'émoji (légende TikTok coupée, texte venu d'une page) dans un seul champ fait refuser toute la demande par
// l'API (« not valid JSON … unpaired surrogate », bureau des tendances, 22 déc. 2026) : retirée de chaque texte à l'envoi
const SEUL = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
function corpsJson(corps) { return JSON.stringify(corps, function (k, v) { return typeof v === 'string' ? v.replace(SEUL, '') : v; }); }
async function requete(k, chemin, methode, corps, delai, espace, porteur) {
  const headers = { 'anthropic-version': '2023-06-01', 'content-type': 'application/json' };
  if (porteur) headers.authorization = 'Bearer ' + k; else headers['x-api-key'] = k;
  if (espace) headers['anthropic-workspace-id'] = espace;
  return (FORCE || fetch)(API + chemin, {
    method: methode,
    headers,
    body: corps ? corpsJson(corps) : undefined,
    signal: AbortSignal.timeout(delai || 100000)
  });
}
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function marquerCle(db, createur, etat, message) {
  const s = Object.assign({}, createur.secrets || {});
  if (!s.claude) return;
  s.claude = Object.assign({}, s.claude, { etat, message: message || null });
  await db.update('hq_createurs', { secrets: s, updated_at: new Date().toISOString() }, { eq: { id: createur.id } }).catch(() => null);
}

// Les modèles qui refusent un outil imposé : la génération 5.5 répond « tool_choice: type "tool" and "any" are not
// supported for this model » (400, rien n'est payé). L'outil leur est alors demandé en clair, avec tool_choice « auto »,
// comme dans la tour ; retenu pour la durée de la fonction. Avant, ce refus passait pour un modèle introuvable : le studio
// essayait l'ancien modèle de repli (claude-sonnet-4-5), fermé aux comptes récents, et toute écriture échouait
// (« Claude a refusé la demande : model: claude-sonnet-4-5 », vidéo d'Emma, 15 nov.).
const SANS_OUTIL_IMPOSE = new Set();
const OUTIL_REFUSE = /tool_choice|forced tool|tool use is not supported/i;
// pour les essais : comme une fonction qui démarre (rien de retenu sur les modèles)
function oublier() { SANS_OUTIL_IMPOSE.clear(); }
function enClair(body, nom) {
  const consigne = 'Réponds en appelant l\'outil ' + nom + ', et seulement lui, directement : aucun texte avant ni après, tout ton travail va dans l\'outil.';
  const messages = body.messages.slice();
  const k = messages.length - 1;
  if (k >= 0 && messages[k].role === 'user') {
    const c = messages[k].content;
    messages[k] = { role: 'user', content: (typeof c === 'string' ? [{ type: 'text', text: c }] : c.slice()).concat([{ type: 'text', text: consigne }]) };
  }
  return Object.assign({}, body, { tool_choice: { type: 'auto' }, messages });
}

// Le modèle prévu n'est pas ouvert à son compte (introuvable, retiré, réservé) : on prend le plus proche de ceux que sa
// clé propose (la liste des modèles ne coûte rien), de la même famille d'abord, le plus récent d'abord.
const MODELE_ABSENT = /^model:|model[^.]{0,80}(not found|does not exist|not available|no longer|deprecated|retired|not have access|no access)|(not found|does not exist|not available|not have access|no access)[^.]{0,80}model/i;
const modeleAbsent = (status, msg) => status === 404 || ((status === 400 || status === 403) && MODELE_ABSENT.test(msg || ''));
const famille = (id) => (/haiku/.test(id) ? 'haiku' : /sonnet/.test(id) ? 'sonnet' : /opus/.test(id) ? 'opus' : null);
const FAMILLES = { fast: ['haiku', 'sonnet'], smart: ['sonnet', 'opus', 'haiku'], genius: ['opus', 'sonnet'] };
// prix prudents quand ce n'est pas le modèle prévu (les générations précédentes coûtent souvent plus cher)
const PRIX_FAMILLE = {
  haiku: { in: 1, out: 5, cacheWrite: 1.25, cacheRead: 0.10 },
  sonnet: { in: 3, out: 15, cacheWrite: 3.75, cacheRead: 0.30 },
  opus: { in: 5, out: 25, cacheWrite: 6.25, cacheRead: 0.50 }
};
const PRIX_TIER = { haiku: 'fast', sonnet: 'smart', opus: 'genius' };
function modeleNomme(id, tier) {
  for (const t of Object.keys(MODELS)) if (MODELS[t].id === id) return Object.assign({}, MODELS[t], { tier, fallback: null });
  const f = famille(id);
  const a = MODELS[PRIX_TIER[f] || tier] || MODELS.smart, b = PRIX_FAMILLE[f] || PRIX_FAMILLE.opus;
  return { tier, id, fallback: null, in: Math.max(a.in, b.in), out: Math.max(a.out, b.out), cacheWrite: Math.max(a.cacheWrite, b.cacheWrite), cacheRead: Math.max(a.cacheRead, b.cacheRead) };
}
async function modelesDe(k, espace, porteur) {
  try {
    const r = await requete(k, '/models?limit=100', 'GET', null, 15000, espace, porteur);
    if (!r.ok) return null;
    const d = await r.json().catch(() => ({}));
    return (Array.isArray(d.data) ? d.data : []).filter((x) => x && typeof x.id === 'string');
  } catch (e) { return null; }
}
async function remplacant(k, espace, porteur, m) {
  const liste = await modelesDe(k, espace, porteur);
  const ids = (liste && liste.length
    ? liste.slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).map((x) => x.id)
    : [m.fallback].filter(Boolean)).filter((id) => id !== m.id && famille(id) && !/fable|mythos/.test(id));
  for (const f of FAMILLES[m.tier] || FAMILLES.smart) {
    const id = ids.find((x) => famille(x) === f);
    if (id) return modeleNomme(id, m.tier);
  }
  return null;
}

// Un appel : un outil à remplir (la réponse), éventuellement des recherches web avant.
// opts = { usage, system, prompt, outil: { name, description, input_schema }, maxTokens, recherches }
// rend { sortie, cout, modele }
// Ce qui reste entier d'une réponse coupée par la longueur : tout, dans l'ordre et tel quel (les recherches et leurs
// résultats doivent repartir exactement comme ils sont arrivés), sauf ce que la coupure a laissé à moitié écrit (notre
// outil, une recherche lancée sans son résultat, une réflexion sans sa signature), les textes vides, et une réflexion
// restée en dernier (une réponse ne se termine pas sur une réflexion).
function entiers(contenu) {
  const resultats = new Set((contenu || []).filter((b) => b && /_tool_result$/.test(b.type || '')).map((b) => b.tool_use_id));
  const out = (contenu || []).filter((b) => {
    if (!b || !b.type) return false;
    if (b.type === 'tool_use') return false;
    if (b.type === 'server_tool_use') return !b.coupe && resultats.has(b.id);
    if (b.type === 'thinking') return !!b.signature;
    if (b.type === 'text') return !!String(b.text || '').trim();
    return true;
  });
  while (out.length && /thinking$/.test(out[out.length - 1].type)) out.pop();
  return out;
}
// Un modèle emballe parfois son travail dans une clé de plus (« { "strategie_seo": { ... } } ») : on le déballe quand
// l'intérieur porte les champs attendus et que l'extérieur n'en porte aucun
function deballer(v, sch) {
  const req = (sch && Array.isArray(sch.required)) ? sch.required : [];
  if (!req.length || !v || typeof v !== 'object' || Array.isArray(v)) return v;
  const k = Object.keys(v);
  if (k.length !== 1 || req.indexOf(k[0]) >= 0) return v;
  let x = v[k[0]];
  if (typeof x === 'string' && /^\s*\{/.test(x)) { try { x = JSON.parse(x); } catch (e) { return v; } }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return v;
  return req.filter((r) => x[r] !== undefined).length * 2 >= req.length ? relire(x, sch) : v;
}
// Un travail vide : aucun champ, ou plus de la moitié des champs obligatoires de l'outil absents. Rend leur liste, ou
// null. (Un champ obligatoire rendu en liste vide, à zéro ou à faux est présent : « aucun » est une réponse.)
function manquants(v, sch) {
  const req = (sch && Array.isArray(sch.required)) ? sch.required : [];
  if (!req.length) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length) return req.slice();
  const absents = req.filter((k) => v[k] === undefined || v[k] === null || v[k] === '');
  return absents.length * 2 > req.length ? absents : null;
}
// Plus le temps de lancer l'appel avant la coupure de la fonction : rien n'est demandé, le passage suivant reprend (ce
// n'est pas un essai). Sauf après une réponse coupée ou vide, déjà payée dans ce même appel : là c'est un essai compté,
// pour qu'une mission ne puisse pas repayer sa première réponse à chaque passage sans jamais s'arrêter.
function sansLeTemps(dejaPaye) {
  return dejaPaye ? new ErreurStudio('claude', 'La réponse de Claude est arrivée incomplète et le temps manquait pour la redemander dans ce passage.')
    : new ErreurStudio('temps', 'Claude n\'avait plus le temps de répondre dans ce passage : l\'équipe reprend au suivant.');
}
// Le plafond de sortie que le modèle annonce dans son refus (« max_tokens: 42000 > 32000, which is the maximum... ») :
// le plus grand nombre du message sous ce qu'on demandait ; à défaut, la moitié
function plafondDit(msg, demande) {
  const ns = (String(msg || '').match(/\b\d{4,7}\b/g) || []).map(Number).filter((n) => n >= 1024 && n < demande);
  return ns.length ? Math.max.apply(null, ns) : Math.max(1024, Math.floor(demande / 2));
}
async function appeler(db, createur, opts) {
  const k = cle(createur);
  const espace = espaceDe(createur);
  const porteur = porteurDe(createur);
  const r = C.reglagesDe(createur);
  let m = modele(createur, opts.usage);
  const st = TEMPS.getStore();
  const fin = (st && st.fin) || Date.now() + 240000;
  const recherches = Math.max(0, Math.min(4, opts.recherches || 0));
  const tools = [opts.outil];
  if (recherches) tools.push({ type: 'web_search_20250305', name: 'web_search', max_uses: recherches });
  // des images jointes (les photos d'un personnage) : Claude les lit par leur adresse (des liens signés de quelques minutes)
  // (quatre au plus, sauf demande contraire : le contrôle d'un modèle 3D compare jusqu'à neuf images)
  const images = (Array.isArray(opts.images) ? opts.images : []).filter((u) => /^https:\/\//.test(String(u || ''))).slice(0, Math.max(1, Math.min(12, Number(opts.imagesMax) || 4)));
  const messages = [{ role: 'user', content: images.length ? images.map((u) => ({ type: 'image', source: { type: 'url', url: u } })).concat([{ type: 'text', text: opts.prompt }]) : opts.prompt }];
  const reponse = opts.maxTokens || 3000;
  let maxTokens = reponse + MARGE_REFLEXION;
  // les plafonds de repli, si le budget du jour ne couvre pas la réservation du premier (voir plus bas)
  let replis = [reponse];
  const tempsMin = tempsPour(reponse);
  let cout = 0, coupures = 0, vides = 0, impose = false, plafonne = false, sortie = null, dernierModele = m.id, premier = null, reprises = 0;
  // où commence, dans la conversation, la suite ajoutée pour redemander l'outil (après une réponse coupée ou vide)
  let suiteDepuis = null;
  for (let tour = 0; tour < 5 && !sortie; tour++) {
    let body = {
      model: m.id,
      max_tokens: maxTokens,
      system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
      messages,
      tools,
      // avec des recherches, le modèle choisit quand remplir l'outil ; sinon (ou quand on le lui redemande) il le remplit tout de suite
      tool_choice: tools.length > 1 && !impose ? { type: 'auto' } : { type: 'tool', name: opts.outil.name }
    };
    if (body.tool_choice.type === 'tool' && SANS_OUTIL_IMPOSE.has(m.id)) body = enClair(body, opts.outil.name);
    // plus assez de temps dans ce passage pour une réponse entière : rien n'est demandé, le passage suivant reprend
    if (fin - Date.now() < tempsMin) throw sansLeTemps(coupures + vides);
    let max = prixMax(m, body, tools.length > 1 ? recherches : 0);
    let resa = await compter(db, createur, max, r.budget_jour);
    // Le budget du jour ne couvre pas ce plafond (la réservation est le prix maximum de la réponse, réflexion comprise) :
    // plutôt que de ne pas appeler, la demande part avec moins de place, comme avant. Une réponse qui n'y tient pas sera
    // coupée, et dite ; jamais le budget n'est dépassé.
    while (!resa.ok && replis.length) {
      maxTokens = replis.shift(); body.max_tokens = maxTokens;
      max = prixMax(m, body, tools.length > 1 ? recherches : 0);
      resa = await compter(db, createur, max, r.budget_jour);
    }
    if (!resa.ok) throw erreur('budget');
    replis = [];
    let rep = null, data = null, derniere = null, sansTemps = false;
    // deux essais au plus ; la réponse arrive au fil de l'eau (un long script ne bute plus sur le délai d'une requête)
    for (let essai = 0; essai < 2; essai++) {
      const delai = Math.min(DELAI_MAX, fin - Date.now());
      if (delai < tempsMin) { sansTemps = essai === 0; break; }
      rep = null; data = null;
      try {
        rep = await requete(k, '/messages', 'POST', Object.assign({}, body, { stream: true }), delai, espace, porteur);
        data = rep.ok ? await lireFlux(rep, SILENCE) : await rep.json().catch(() => ({}));
      } catch (e) {
        // délai dépassé ou réponse coupée en route : la demande a pu être faite et payée, la réservation reste au prix maximum
        if (rep && rep.ok) { console.warn('[studio] Claude coupé en route (' + m.id + ', créatrice ' + createur.id + ') : ' + court(e.message, 200)); depenser(max); throw erreur('surcharge', 'réponse de Claude coupée en route'); }
        if (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw erreur('surcharge', 'pas de réponse de Claude');
        derniere = e; rep = null; await pause(2000 * (essai + 1)); continue;
      }
      if (rep.status === 429 || rep.status === 529 || rep.status >= 500) { derniere = new Error(messageDe(data) || ('HTTP ' + rep.status)); await pause(2500 * (essai + 1)); continue; }
      break;
    }
    if (!rep || !rep.ok) {
      await compter(db, createur, -max);
      if (sansTemps) throw sansLeTemps(coupures + vides);
      const msg = messageDe(data) || (derniere && derniere.message) || 'injoignable';
      // la vraie réponse de Claude dans les journaux de Vercel (jamais la clé)
      console.warn('[studio] Claude ' + (rep ? rep.status : 'injoignable') + ' (' + m.id + ', ' + (opts.outil && opts.outil.name) + ', créatrice ' + createur.id + ') : ' + court(msg, 300));
      if (!rep || rep.status === 429 || rep.status === 529 || rep.status >= 500) throw erreur('surcharge', msg);
      if (rep.status === 401) { await marquerCle(db, createur, 'refusee', 'Claude a refusé la clé le ' + new Date().toLocaleDateString('fr-FR')); throw erreur('cle_refusee'); }
      if (rep.status === 400 && SANS_ESPACE.test(msg)) { await marquerCle(db, createur, 'refusee', 'clé liée à aucun espace de travail : recolle-la'); throw erreur('cle_espace'); }
      if (/credit balance|usage limit|spend limit|billing|regain access/i.test(msg)) { await marquerCle(db, createur, 'credit', court(msg, 160)); throw erreur('credit', msg); }
      if (reprises < 4) {
        // la génération 5.5 refuse l'outil imposé : demandé en clair, au même tour (le refus ne coûte rien)
        if (rep.status === 400 && OUTIL_REFUSE.test(msg) && body.tool_choice.type !== 'auto') { SANS_OUTIL_IMPOSE.add(m.id); reprises++; tour--; continue; }
        if (rep.status === 400 && /web_search/i.test(msg) && tools.length > 1) { tools.pop(); reprises++; tour--; continue; }
        // le plafond de sortie dépasse celui du modèle (un modèle de repli plus petit) : repris à sa mesure
        if (rep.status === 400 && /max_tokens/i.test(msg) && !plafonne) { plafonne = true; maxTokens = plafondDit(msg, maxTokens); reprises++; tour--; continue; }
        // Claude refuse la suite de la conversation (les blocs qu'on lui renvoie) : la demande d'origine repart seule, avec
        // la place déjà agrandie. Le refus ne coûte rien ; au pire les recherches sont refaites.
        if (rep.status === 400 && suiteDepuis != null) { console.warn('[studio] suite refusée par Claude, la demande repart seule (' + m.id + ', ' + opts.outil.name + ') : ' + court(msg, 200)); messages.splice(suiteDepuis); suiteDepuis = null; impose = false; reprises++; tour--; continue; }
        if (!premier && modeleAbsent(rep.status, msg)) {
          premier = { id: m.id, msg };
          const autre = await remplacant(k, espace, porteur, m);
          if (autre) { console.warn('[studio] ' + m.id + ' indisponible pour la créatrice ' + createur.id + ' : ' + autre.id + ' à la place'); m = autre; reprises++; tour--; continue; }
        }
      }
      // la cause première d'abord : quand le modèle de remplacement échoue aussi, son refus ne cache plus le premier
      const detail = premier && premier.id !== m.id ? premier.id + ' : ' + premier.msg + ' ; ' + m.id + ' : ' + msg : msg;
      throw new ErreurStudio('claude', 'Claude a refusé la demande : ' + court(detail, 240));
    }
    const prix = prixReel(m, data.usage);
    cout += prix;
    depenser(prix);
    await compter(db, createur, prix - max);
    dernierModele = data.model || m.id;
    if ((createur.secrets || {}).claude && (createur.secrets.claude.etat || 'ok') !== 'ok') await marquerCle(db, createur, 'ok');
    const contenu = data.content || [];
    const t = contenu.find((b) => b.type === 'tool_use' && b.name === opts.outil.name);
    // Coupé par la longueur, ou un outil dont le JSON ne se relit pas : son entrée vide n'est JAMAIS un travail rendu
    // (une stratégie SEO et un plan Google Ads vides ont été gardés et payés ainsi, boutique Moufli, 18 déc.). Une seule
    // reprise, avec le plafond le plus haut ; coupé encore, c'est une erreur, que la mission affiche.
    if (data.stop_reason === 'max_tokens' || (t && t.coupe)) {
      console.warn('[studio] réponse coupée par la longueur (' + m.id + ', ' + opts.outil.name + ', ' + ((data.usage || {}).output_tokens || '?') + ' jetons écrits sur ' + maxTokens + ', créatrice ' + createur.id + ')');
      if (coupures >= 1 || maxTokens >= JETONS_MAX || plafonne) throw new ErreurStudio('claude', 'La réponse de Claude a été coupée par sa longueur (' + maxTokens + ' jetons) : le travail n\'est pas rendu, rien n\'est gardé.');
      coupures++;
      // (si le budget du jour ne couvre pas le plafond le plus haut : le double de ce qui vient d'être coupé)
      replis = [maxTokens * 2].filter((n) => n < JETONS_MAX);
      maxTokens = JETONS_MAX;
      // des recherches déjà faites et payées : on les garde (les blocs entiers, tels qu'ils sont arrivés) et on redemande
      // l'outil seul ; sinon la même demande repart, avec plus de place
      const garde = entiers(contenu);
      if (garde.some((b) => /_tool_result$/.test(b.type || ''))) {
        suiteDepuis = messages.length;
        messages.push({ role: 'assistant', content: garde });
        messages.push({ role: 'user', content: 'Ta réponse a été coupée par sa longueur avant la fin. Appelle maintenant l\'outil ' + opts.outil.name + ' avec ton travail complet, directement : aucun texte avant ni après, aucune nouvelle recherche.' });
        impose = true;
      }
      continue;
    }
    if (t) {
      const lu = deballer(relire(t.input || {}, opts.outil.input_schema), opts.outil.input_schema);
      const absents = manquants(lu, opts.outil.input_schema);
      if (!absents) { sortie = lu; break; }
      // l'outil appelé vide, ou sans la plupart de ses champs obligatoires : redemandé une fois, entier
      console.warn('[studio] travail rendu vide (' + m.id + ', ' + opts.outil.name + ', ' + absents.length + ' champs absents, créatrice ' + createur.id + ')');
      // chaque outil appelé doit recevoir sa réponse (la conversation ne se poursuit pas sans)
      const appeles = contenu.filter((b) => b.type === 'tool_use' && b.id);
      if (vides >= 1 || !appeles.length) throw new ErreurStudio('claude', 'Claude a rendu un travail vide (' + court(absents.join(', '), 120) + ' absents) : rien n\'est gardé.');
      vides++;
      const consigne = 'Travail incomplet : il manque ' + court(absents.join(', '), 200) + '. Rappelle l\'outil ' + opts.outil.name + ' avec tous ses champs remplis.';
      if (suiteDepuis == null) suiteDepuis = messages.length;
      messages.push({ role: 'assistant', content: contenu });
      messages.push({ role: 'user', content: appeles.map((b) => ({ type: 'tool_result', tool_use_id: b.id, is_error: true, content: b === t ? consigne : 'Un seul appel est attendu.' })) });
      impose = true;
      continue;
    }
    messages.push({ role: 'assistant', content: contenu });
    if (data.stop_reason === 'pause_turn') continue;
    messages.push({ role: 'user', content: 'Appelle maintenant l\'outil ' + opts.outil.name + ' avec ton travail, directement, sans texte autour.' });
    tools.splice(1);
  }
  if (!sortie) throw new ErreurStudio('claude', 'Claude n\'a pas rendu le travail demandé (réponse incomplète)');
  return { sortie, cout: Math.round(cout * 1e6) / 1e6, modele: dernierModele };
}

// Ce qu'elle a collé : la clé seule (même entourée de texte, coupée par un retour à la ligne, avec des caractères
// invisibles), ou la raison précise pour laquelle ce n'en est pas une. La forme des clés change avec les comptes Claude
// (sk-ant-api03-..., ou sans « api » pour les clés personnelles récentes) : on n'exige rien de plus qu'une longue suite
// sans espace, et c'est Claude qui dit si elle marche.
const MASQUE = /\.\.\.|…|•|\*{2,}/;
const debut = (s) => s.length + ' caractères, commence par « ' + court(s.slice(0, 4), 6) + '… »';
function lireCle(brut) {
  const s = SEC.cleCollee(brut);
  if (!s) return { erreur: 'colle ta clé dans la case' };
  if (MASQUE.test(s)) return { erreur: 'c\'est la version raccourcie d\'une clé (avec des points) : la clé entière ne s\'affiche qu\'une fois, quand tu la crées. Crée une nouvelle clé et copie-la tout de suite avec le bouton de copie' };
  // la clé qui commence par sk-ant- si elle est entourée de texte, sinon tout ce qui a été collé
  const m = /sk-ant-[A-Za-z0-9_\-.~+/=:]+/.exec(s);
  const k = (m ? m[0] : s).replace(/[.,;:!?)\]]+$/, '');
  if (/^sk-ant-admin/.test(k)) return { erreur: 'c\'est une clé d\'administration : crée une clé normale (Settings, API keys, Create key)' };
  if (!m && k.length < 30) return { erreur: 'ce que tu as collé n\'est pas une clé Claude (' + debut(k) + ') : une clé est une longue suite d\'une centaine de caractères. Si ton téléphone a rempli la case tout seul, efface et colle ta clé' };
  if (k.length < 30) return { erreur: 'ta clé est incomplète (' + k.length + ' caractères au lieu d\'une centaine) : recopie-la en entier' };
  if (!/^[\x21-\x7e]+$/.test(k)) return { erreur: 'ta clé contient des caractères inattendus (' + debut(k) + ') : recopie-la avec le bouton de copie' };
  return { cle: k, connue: !!m };
}

// une clé personnelle qui n'est liée à aucun espace de travail : on cherche le sien (celui par défaut d'abord)
async function trouverEspace(k, porteur) {
  let r;
  try { r = await requete(k, '/organizations/workspaces?include_default=true&limit=20', 'GET', null, 15000, null, porteur); } catch (e) { return null; }
  if (!r.ok) return null;
  const d = await r.json().catch(() => ({}));
  const l = (Array.isArray(d.data) ? d.data : []).filter((w) => w && ESPACE_VALIDE.test(String(w.id || '')) && !w.archived_at);
  const choisi = l.find((w) => w.is_default === true) || l.find((w) => /default|défaut/i.test(String(w.name || ''))) || l[0];
  return choisi ? String(choisi.id) : null;
}
const messageDe = (d) => (d && d.error && d.error.message) || '';
const SANS_ESPACE_TROUVE = 'ta clé n\'est liée à aucun espace de travail et le studio n\'a pas pu le trouver : recrée-la en choisissant l\'espace « Default » (Workspace) dans la fenêtre de création';

// Une clé collée par la créatrice : est-ce bien une clé, Claude la connaît-il, reste-t-il du crédit ?
// (la liste des modèles ne coûte rien ; l'essai d'un mot coûte moins d'un millième de centime). Rend aussi la clé
// nettoyée et, pour une clé personnelle sans espace de travail, l'espace à nommer dans chaque demande.
async function essayerCle(brut) {
  const lu = lireCle(brut);
  if (lu.erreur) return { erreur: lu.erreur };
  const k = lu.cle;
  let espace = null, porteur = false;
  const refus = (status, d) => {
    const m = messageDe(d);
    if (/expired/i.test(m)) return { erreur: 'Claude refuse cette clé : elle a expiré. Crée-en une nouvelle avec l\'expiration « Never »' };
    if (/^sk-ant-oat/.test(k)) return { erreur: 'c\'est un jeton de connexion (Claude Code ou ton abonnement Claude), pas une clé : crée une clé sur platform.claude.com, Settings, API keys' };
    if (status === 403) return { erreur: 'Claude refuse cette clé (' + court(m || 'accès refusé', 100) + ')' };
    if (!lu.connue) return { erreur: 'Claude ne reconnaît pas ce que tu as collé (' + debut(k) + ') : copie la clé en entier, avec le bouton de copie, juste après l\'avoir créée' };
    return { erreur: 'Claude ne reconnaît pas cette clé (supprimée, ou mal copiée : copie-la en entier)' };
  };
  // la liste des modèles (gratuit) : d'abord avec l'en-tête historique, puis en « Bearer » si la clé n'y passe pas
  const modeles = () => requete(k, '/models?limit=5', 'GET', null, 15000, espace, porteur);
  let r, d;
  try { r = await modeles(); } catch (e) { return { erreur: 'Claude ne répond pas, réessaie dans une minute' }; }
  d = await r.json().catch(() => ({}));
  if (r.status === 401) {
    porteur = true;
    try { const r2 = await modeles(); const d2 = await r2.json().catch(() => ({})); if (r2.status !== 401) { r = r2; d = d2; } else porteur = false; } catch (e) { porteur = false; }
  }
  if (r.status === 401 || r.status === 403) return refus(r.status, d);
  if (r.status === 400 && SANS_ESPACE.test(messageDe(d))) {
    espace = await trouverEspace(k, porteur);
    if (!espace) return { erreur: SANS_ESPACE_TROUVE };
    try { r = await modeles(); } catch (e) { return { erreur: 'Claude ne répond pas, réessaie dans une minute' }; }
    d = await r.json().catch(() => ({}));
    if (r.status === 401 || r.status === 403) return refus(r.status, d);
  }
  if (!r.ok) return { erreur: 'Claude répond ' + r.status + (messageDe(d) ? ' (' + court(messageDe(d), 100) + ')' : '') + ', réessaie dans une minute' };
  // un mot (moins d'un millième de centime) : reste-t-il du crédit ?
  const essai = () => requete(k, '/messages', 'POST', { model: MODELS.fast.id, max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] }, 30000, espace, porteur);
  const reconnue = (x) => Object.assign({ ok: true, cle: k, espace, porteur }, x || {});
  let e;
  try { e = await essai(); } catch (x) { return reconnue({ avertissement: 'clé reconnue, mais l\'essai n\'a pas abouti : on verra à la première vidéo' }); }
  let msg = '';
  if (!e.ok) {
    msg = messageDe(await e.json().catch(() => ({})));
    // la liste des modèles passe sans espace de travail, pas l'écriture : on le cherche et on réessaie
    if (e.status === 400 && SANS_ESPACE.test(msg) && !espace) {
      espace = await trouverEspace(k, porteur);
      if (!espace) return { erreur: SANS_ESPACE_TROUVE };
      try { e = await essai(); } catch (x) { return reconnue({ avertissement: 'clé reconnue, mais l\'essai n\'a pas abouti : on verra à la première vidéo' }); }
      msg = e.ok ? '' : messageDe(await e.json().catch(() => ({})));
    }
  }
  if (e.ok) return reconnue();
  if (e.status === 401) return refus(401, { error: { message: msg } });
  if (/credit balance|billing|purchase credits/i.test(msg)) return reconnue({ credit: false, avertissement: 'ta clé marche, mais ton compte n\'a pas encore de crédit : ajoute 5 $ dans Billing (étape 2) avant ta première vidéo' });
  if (/usage limit|spend limit/i.test(msg)) return reconnue({ credit: false, avertissement: 'ta clé marche, mais ton compte a atteint sa limite de dépense : monte-la dans Limits' });
  if (e.status === 404 || /model/i.test(msg)) return reconnue();
  return reconnue({ avertissement: 'clé reconnue (essai : ' + court(msg || ('HTTP ' + e.status), 80) + ')' });
}

module.exports = { corpsJson, appeler, essayerCle, lireCle, modele, modeleNomme, remplacant, prixMax, prixReel, compter, ErreurStudio, MESSAGES, TIERS, forcer, avecEcheance, resteTemps, avecDepense, tempsPour, MARGE_REFLEXION, JETONS_MAX, oublier };
