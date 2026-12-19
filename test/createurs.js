// Le studio des créatrices sans réseau : Louis crée un compte, la créatrice ouvre son lien, règle sa chaîne, branche sa
// clé Claude, lance une vidéo ; son équipe l'écrit, la note, la fait réécrire, l'adapte en anglais ; Lou choisit les
// images ; l'usine monte les deux langues ; Sacha publie par upload-post. Puis : le budget du jour, une clé refusée, le
// pilote automatique, le ménage des vieux fichiers, et les portes (une autre créatrice, une autre origine, les essais).
// Claude, Pexels, GitHub, le stockage et upload-post sont simulés.
// Lance : node test/createurs.js
'use strict';
process.env.HQ_LOCAL = '1';
process.env.CRON_SECRET = 'cron-secret-de-test-assez-long-pour-servir-de-cle-0123456789';
process.env.HQ_GITHUB_TOKEN = 'github_pat_test0123456789abcdefghij';
process.env.HQ_USINE_SECRET = 'usine-secret-de-test-0123456789abcdef0123456789';
process.env.HQ_PEXELS_KEY = 'pexels-test';
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_STUDIO_CLE;

const assert = require('assert');
const DB = require('../lib/db');
const db = DB.memory();
DB.forcer(db);
const A = require('../lib/acces');
A.rythme(0);
const C = require('../lib/createurs');
const SEC = require('../lib/createurs/secret');
const CL = require('../lib/createurs/claude');
const IM = require('../lib/createurs/images');
const P = require('../lib/createurs/publication');
const E = require('../lib/createurs/equipe');
const CH = require('../lib/createurs/chaine');
const ADM = require('../lib/createurs/admin');
const G = require('../lib/studio/github');
const ST = require('../lib/studio/stockage');
const studio = require('../api/studio');
const usine = require('../api/usine');
const M = require('../usine/montage');
const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));

/* ── un découpage de clip simulé : deux chevaliers, quatre plans (un plan sans personnage, un élément inconnu, un moment
   fort hors du plan), la musique, le noir final ── */
function storyboardFaux(n) {
  return {
    titre: 'Les chevaliers de Monaco', style: 'photorealistic live-action footage, ARRI Alexa, anamorphic lenses, warm Mediterranean light, subtle film grain',
    coherence: 'The knights\' faces are never visible behind their closed great helms.',
    elements: [
      { id: 'A', nom: 'Chevalier noir', nom_en: 'Knight A', type: 'personnage', description: 'a medieval knight in blackened steel plate armor with engraved gold details, closed great helm with narrow eye slits, thick gold Cuban link chain, sheathed longsword' },
      { id: 'B', nom: 'Chevalier chrome', nom_en: 'Knight B', type: 'personnage', description: 'a medieval knight in mirror-polished chrome steel plate armor, closed great helm with narrow eye slits, thick gold Cuban link chain, sheathed longsword' }
    ],
    plans: [
      { duree: 3, image: 'Low angle on Place du Casino, a matte black Lamborghini with gold rims stopping in front of the Hotel de Paris' + (n > 1 ? ', golden hour' : ''), mouvement: 'slow tracking shot along the bodywork, the facade reflected in the paint', son: 'engine roar, tires on cobblestones', elements: [], effet: 'aucun', accent: -1, resume: 'La Lamborghini arrive devant l\'Hôtel de Paris' },
      { duree: 3, image: 'The scissor doors of the Lamborghini are open, Knight A and Knight B stepping out on the square', mouvement: 'slow motion, gold chains swinging, tourists film with their phones', son: 'doors hiss, crowd murmur', elements: ['A', 'B'], effet: 'secousse', accent: 1.2, resume: 'Les chevaliers descendent' },
      { duree: 2, image: 'Close-up of Knight B slapping a thick stack of euro banknotes on a glass counter', mouvement: 'quick punch-in on the cash', son: 'cash slap on glass', elements: ['B', 'Z'], effet: 'zoom', accent: 0.8, resume: 'Les billets claquent sur le comptoir' },
      { duree: 3.5, image: 'Sunset, extreme close-up of Knight A\'s helmet, a lighter flame at the visor slit', mouvement: 'thick white smoke pours out of the eye slits, harbour lights blurred behind', son: 'lighter click', elements: ['A'], effet: 'flash', accent: 99, resume: 'La fumée sort du casque' }
    ],
    musique: 'dark luxurious trap beat, 140 BPM, heavy 808 bass, crisp hi-hats, cinematic strings, menacing, no vocals',
    fin_noir: true, description: 'Les chevaliers les plus riches de Monaco. Tu choisis lequel ?', hashtags: ['#monaco', 'ia', 'chevaliers'], titre_youtube: 'Des chevaliers milliardaires à Monaco'
  };
}

/* ── Claude simulé ── */
const CLAUDE = { appels: [], refusee: false, sansCredit: false, notes: [6.2, 8.6], cles: [], espaces: [] };
// une clé personnelle liée à aucun espace de travail : chaque demande doit nommer l'espace (sauf la liste des espaces)
const SANS_ESPACE = { type: 'error', error: { type: 'invalid_request_error', message: 'This API key is not scoped to a workspace, so this request must include the anthropic-workspace-id header with the ID of the workspace to use. Add the header, or use an API key that is scoped to a workspace.' } };
let nTool = 0;
const repJson = (code, d) => ({ ok: code < 300, status: code, json: async () => d, text: async () => JSON.stringify(d) });
// comme la vraie API : la génération 5.5 refuse un outil imposé (400, rien n'est payé) ; l'outil demandé en clair passe
const { MODELS } = require('../lib/config');
const GEN55 = [MODELS.fast.id, MODELS.smart.id, MODELS.genius.id];
const REFUS_OUTIL = { type: 'error', error: { type: 'invalid_request_error', message: 'tool_choice: type "tool" and "any" are not supported for this model.' } };
// les modèles fermés aux comptes récents (l'ancien modèle de repli du studio), et un compte où le modèle moyen n'est
// pas ouvert : sa liste de modèles ne le propose pas
CLAUDE.fermes = ['claude-sonnet-4-5'];
const LISTE_FERMEE = [{ id: 'claude-haiku-5-5', created_at: '2026-10-07T00:00:00Z' }, { id: 'claude-fable-5-2', created_at: '2026-11-09T00:00:00Z' }, { id: 'claude-sonnet-4-6', created_at: '2026-02-17T00:00:00Z' }, { id: 'claude-sonnet-5', created_at: '2026-06-30T00:00:00Z' }, { id: 'claude-opus-5-5', created_at: '2026-09-22T00:00:00Z' }];
const texteDe = (c) => (typeof c === 'string' ? c : (c || []).map((b) => b.text || '').join('\n\n'));
// la réponse en flux (server-sent events), découpée en morceaux qui coupent les lignes n'importe où
function enFlux(d) {
  CLAUDE.flux = (CLAUDE.flux || 0) + 1;
  const u = d.usage || {};
  const ev = [{ type: 'message_start', message: { id: 'msg_f', type: 'message', role: 'assistant', model: d.model, content: [], stop_reason: null, usage: { input_tokens: u.input_tokens || 0, output_tokens: 1 } } }];
  (d.content || []).forEach((b, i) => {
    if (b.type === 'tool_use' || b.type === 'server_tool_use') {
      // (b.json : le texte brut de l'entrée, pour un outil coupé en plein milieu)
      ev.push({ type: 'content_block_start', index: i, content_block: { type: b.type, id: b.id, name: b.name, input: {} } });
      const j = b.json != null ? b.json : JSON.stringify(b.input || {});
      for (let k = 0; k < j.length; k += 37) ev.push({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: j.slice(k, k + 37) } });
    } else if (b.type === 'thinking') {
      // la réflexion n'est pas rendue (display « omitted ») : un bloc vide, puis sa signature
      ev.push({ type: 'content_block_start', index: i, content_block: { type: 'thinking', thinking: '', signature: '' } });
      if (b.signature) ev.push({ type: 'content_block_delta', index: i, delta: { type: 'signature_delta', signature: b.signature } });
    } else if (b.type === 'web_search_tool_result') {
      ev.push({ type: 'content_block_start', index: i, content_block: b });
    } else {
      ev.push({ type: 'content_block_start', index: i, content_block: { type: 'text', text: '' } });
      ev.push({ type: 'content_block_delta', index: i, delta: { type: 'text_delta', text: b.text || '' } });
    }
    if (!b.ouvert) ev.push({ type: 'content_block_stop', index: i });
  });
  // (d.interrompu : la connexion tombe avant la fin, ni raison d'arrêt ni fin de message)
  if (!d.interrompu) {
    ev.push({ type: 'message_delta', delta: { stop_reason: d.stop_reason }, usage: Object.assign({ output_tokens: u.output_tokens || 0 }, u.server_tool_use ? { server_tool_use: u.server_tool_use } : {}) });
    ev.push({ type: 'message_stop' });
  }
  const octets = new TextEncoder().encode(ev.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''));
  let pos = 0;
  return { ok: true, status: 200, body: new ReadableStream({ pull(c) { if (pos >= octets.length) { c.close(); return; } c.enqueue(octets.slice(pos, pos + 53)); pos += 53; } }) };
}
const reponse = (body, d) => (body.stream ? enFlux(d) : repJson(200, d));
function scriptFaux(beatsN, avecImages, version, ia) {
  // en images IA, la plume écrit aussi la scène pour l'IA, son mouvement, une recherche de secours et l'univers commun
  const visuel = (i) => (ia
    ? { prompt: 'A fluffy flamingo chick in scene ' + (i + 1) + ', wading through a pink salt lake at sunrise, close-up', mouvement: 'slow push-in, ripples spreading', requete: 'flamingo lake', description: 'Un petit flamant' }
    : { requete: i === 3 ? 'introuvable chose' : ['blue sky clouds', 'sunlight through clouds', 'sunset over sea', 'rainbow after rain', 'night stars sky', 'airplane above clouds', 'storm clouds moving', 'children looking up sky', 'mountain sky timelapse'][i % 9], requete2: i === 3 ? 'introuvable aussi' : 'sky view ' + (i + 1), description: 'Un ciel bleu' });
  return Object.assign({
    titre: 'Pourquoi le ciel est bleu' + (version > 1 ? ' (v' + version + ')' : ''), accroche: 'Le ciel n\'est *pas* bleu',
    beats: Array.from({ length: beatsN }, (_, i) => Object.assign({ voix: (i === 0 ? 'Le ciel n\'est pas *vraiment* bleu.' : 'Phrase numéro ' + (i + 1) + ' qui explique une chose simple et vraie.'), ecran: 'Écran ' + (i + 1) }, avecImages ? { visuel: visuel(i) } : {})),
    description: 'Tu savais ? Dis-moi en commentaire.', hashtags: ['#science', 'ciel', 'le ciel'], titre_youtube: 'Le ciel n\'est pas bleu #shorts', image_generale: 'sky timelapse'
  }, ia ? { direction: 'A grey fluffy flamingo chick with big curious eyes, pastel pink salt lake, golden light "always"' } : {});
}
CL.forcer(async (url, o) => {
  // la clé arrive par l'en-tête historique (x-api-key) ou en « Bearer » ; certaines clés ne passent qu'en Bearer
  const cleRecue = o.headers['x-api-key'] || String(o.headers.authorization || '').replace(/^Bearer /, '');
  if (/porteur/.test(cleRecue) && o.headers['x-api-key']) return repJson(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  if (/^sk-ant-oat/.test(cleRecue)) return repJson(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
  const sansEspace = /sans-espace/.test(cleRecue) && !o.headers['anthropic-workspace-id'];
  if (/\/organizations\/workspaces/.test(url)) return repJson(200, { data: [{ id: 'wrkspc_01Projet', type: 'workspace', name: 'Projet', archived_at: null }, { id: 'wrkspc_01Default', type: 'workspace', name: 'Default Workspace', archived_at: null }], has_more: false });
  if (/\/models/.test(url)) return CLAUDE.refusee ? repJson(401, { error: { message: 'invalid x-api-key' } }) : sansEspace ? repJson(400, SANS_ESPACE) : repJson(200, { data: /compte-ferme/.test(cleRecue) ? LISTE_FERMEE : [] });
  if (sansEspace) return repJson(400, SANS_ESPACE);
  CLAUDE.espaces.push(o.headers['anthropic-workspace-id'] || null);
  const body = JSON.parse(o.body);
  CLAUDE.cles.push(cleRecue);
  CLAUDE.porteurs = (CLAUDE.porteurs || []).concat([!!o.headers.authorization]);
  if (CLAUDE.refusee) return repJson(401, { error: { message: 'invalid x-api-key' } });
  if (CLAUDE.sansCredit) return repJson(400, { error: { message: 'Your credit balance is too low to access the Anthropic API.' } });
  if (body.max_tokens === 1) return repJson(200, { content: [{ type: 'text', text: 'o' }], usage: { input_tokens: 8, output_tokens: 1 } });
  if (CLAUDE.fermes.indexOf(body.model) >= 0 || (/compte-ferme/.test(cleRecue) && body.model === MODELS.smart.id) || /compte-vide/.test(cleRecue)) {
    CLAUDE.introuvables = (CLAUDE.introuvables || 0) + 1;
    return repJson(404, { type: 'error', error: { type: 'not_found_error', message: 'model: ' + body.model } });
  }
  if (GEN55.indexOf(body.model) >= 0 && body.tool_choice && (body.tool_choice.type === 'tool' || body.tool_choice.type === 'any')) { CLAUDE.refusOutil = (CLAUDE.refusOutil || 0) + 1; return repJson(400, REFUS_OUTIL); }
  const dernier = body.messages[body.messages.length - 1];
  const enClair = !!(body.tool_choice && body.tool_choice.type === 'auto' && /Réponds en appelant l'outil/.test(texteDe(dernier.content)));
  if (enClair) CLAUDE.enClair = (CLAUDE.enClair || 0) + 1;
  CLAUDE.corps = body;
  const outil = body.tools[0].name;
  const prompt = texteDe(body.messages[0].content);
  CLAUDE.appels.push({ outil, model: body.model, max_tokens: body.max_tokens, prompt, enClair, flux: !!body.stream, corps: body });
  // des réponses écrites d'avance, une par appel (une fonction reçoit la demande ; null laisse passer la réponse normale)
  if (CLAUDE.suite && CLAUDE.suite.length) {
    const x = CLAUDE.suite.shift(), d = typeof x === 'function' ? await x(body, outil) : x;
    if (d && d.refus) return repJson(d.refus, { type: 'error', error: { type: 'invalid_request_error', message: d.message } });
    if (d) return reponse(body, Object.assign({ model: body.model, stop_reason: 'tool_use', usage: { input_tokens: 3000, output_tokens: 900 } }, d));
  }
  // un tour où le modèle parle sans remplir l'outil, une réponse coupée par la longueur en plein outil
  if (CLAUDE.texteSeul) { CLAUDE.texteSeul = false; return reponse(body, { model: body.model, content: [{ type: 'text', text: 'Je réfléchis à tes idées.' }], stop_reason: 'end_turn', usage: { input_tokens: 3000, output_tokens: 40 } }); }
  if (CLAUDE.coupe) { CLAUDE.coupe = false; return reponse(body, { model: body.model, content: [{ type: 'tool_use', id: 'tu_coupe', name: outil, input: {} }], stop_reason: 'max_tokens', usage: { input_tokens: 3000, output_tokens: body.max_tokens } }); }
  let input;
  if (outil === 'proposer_idees') input = { idees: [1, 2, 3, 4, 5].map((i) => ({ titre: 'Idée ' + i + ' sur le ciel', accroche: 'Accroche ' + i, angle: 'Angle ' + i, pourquoi: 'Parce que ' + i })) };
  else if (outil === 'choisir_images') {
    // Lou choisit : la première vidéo de chaque phrase, sauf celles dites hors sujet (aucune, et l'image à créer)
    const blocs = prompt.split(/\n\n(?=PHRASE \d+ :)/).filter((x) => /^PHRASE \d+ :/.test(x.replace(/^[^]*?(PHRASE \d+ :)/, '$1')));
    input = { choix: blocs.map((x) => {
      const n = Number(/PHRASE (\d+) :/.exec(x)[1]);
      const hors = (CLAUDE.horsSujet || []).indexOf(n) >= 0 || /aucune vidéo trouvée/.test(x);
      return hors ? { phrase: n, video: 0, image: 'A friendly 3D illustration of the human stomach digesting food, soft light, clean background' } : { phrase: n, video: CLAUDE.choixVideo || 1 };
    }) };
    CLAUDE.choix = (CLAUDE.choix || []).concat([{ prompt, choix: input.choix }]);
  }
  else if (outil === 'ecrire_script') { const vis = body.tools[0].input_schema.properties.beats.items.properties.visuel; input = scriptFaux(9, !!vis, CLAUDE.appels.filter((x) => x.outil === 'ecrire_script').length, !!(vis && vis.properties.prompt)); CLAUDE.appels[CLAUDE.appels.length - 1].system = JSON.stringify(body.system); }
  else if (outil === 'noter_script') { const n = CLAUDE.notes.length > 1 ? CLAUDE.notes.shift() : CLAUDE.notes[0]; input = { notes: { accroche: n, promesse: n, rythme: n, boucles: n, gain: n, fin: n, clarte: n, ton: n, images: n }, points_forts: ['L\'accroche'], corrections: n < 7.5 ? ['Phrase 2 : plus court'] : [], verdict: 'Note ' + n }; }
  else if (outil === 'decouper_clip') { CLAUDE.appels[CLAUDE.appels.length - 1].system = JSON.stringify(body.system); input = storyboardFaux(CLAUDE.appels.filter((x) => x.outil === 'decouper_clip').length); }
  else if (outil === 'adapter_script') { const src = JSON.parse(prompt.split('L\'ORIGINALE :\n')[1].split('\n\nAppelle')[0]); input = { titre: 'Why the sky is blue', accroche: 'The sky is *not* blue', beats: src.beats.map((b, i) => ({ voix: 'English sentence ' + (i + 1) + ' that says the same thing.', ecran: 'Screen ' + (i + 1) })), description: 'Did you know?', hashtags: ['science'], titre_youtube: 'The sky is not blue' }; }
  // (18 nov.) le texte d'un clip dans d'autres langues, les questions avant d'écrire, le portrait d'un personnage, la
  // conversation avec l'équipe
  else if (outil === 'adapter_textes') { const codes = (/dans ces langues : ([^.]+)\./.exec(prompt) || [])[1].split(', ').map((x) => x.split(' ')[0]); input = { versions: codes.map((l) => ({ langue: l, titre: 'Title ' + l, description: 'Text ' + l + ', which one?', hashtags: ['#tag' + l, 'ai'], titre_youtube: 'YT ' + l })) }; }
  else if (outil === 'poser_questions') input = { questions: [{ question: 'Tu veux finir comment ?', choix: ['Par une question', 'Par une chute'] }, { question: 'Un exemple à toi ?', choix: ['Oui', 'Non', 'Mon chat'] }, { question: 'Sans choix', choix: ['seul'] }] };
  else if (outil === 'decrire_personnage') { CLAUDE.portraits = (CLAUDE.portraits || []).concat([body.messages[0].content]); input = { nom_en: 'Lila the red fox', description_en: 'A small red fox with a white chest and big amber eyes, wearing a bright yellow raincoat with wooden toggles, stylized 3D look' }; }
  else if (outil === 'repondre') {
    CLAUDE.discussions = (CLAUDE.discussions || []).concat([{ system: JSON.stringify(body.system), prompt }]);
    const msg = (/SON MESSAGE : « ([^]*) »\n\nAppelle/.exec(prompt) || [])[1] || '';
    const n = Number((/vidéo (\d+)/.exec(msg) || [])[1]) || null;
    if (/espagnol/.test(msg)) input = { qui: 'traduction', message: 'Je lance l\'espagnol, environ 9 centimes.', actions: [{ type: 'ajouter_langues', video: n, langues: ['es'] }] };
    else if (/clip/.test(msg)) input = { qui: 'realisation', message: 'Voilà le clip que je te propose.', actions: [{ type: 'creer_clip', prompt: 'A red fox in a yellow raincoat runs through neon Tokyo at night. Shot 1 (3s): close-up. Shot 2 (3s): wide.', qualite: 'pro' }] };
    else if (/retiens/.test(msg)) input = { qui: 'idees', message: 'Noté.', actions: [{ type: 'retenir', texte: 'Elle adore les chutes absurdes' }, { type: 'modifier_reglages', reglages: { budget_jour: 150, chaine: { ton: 'absurde et tendre' } } }, { type: 'consignes', role: 'plume', texte: 'Toujours une chute absurde' }] };
    else input = { qui: 'idees', message: 'Dis-m\'en plus sur ta chaîne.', questions: [{ question: 'Ton public ?', choix: ['Ados', 'Jeunes adultes'] }] };
  }
  nTool++;
  return reponse(body, { model: body.model, content: [{ type: 'tool_use', id: 'tu_' + nTool, name: outil, input }], stop_reason: 'tool_use', usage: { input_tokens: 4000, output_tokens: 1500 } });
});

/* ── Pexels simulé : des vidéos verticales, sauf pour une recherche introuvable ── */
const PEXELS = { recherches: [] };
IM.forcer(async (url) => {
  const q = decodeURIComponent((url.match(/query=([^&]+)/) || [])[1] || '');
  PEXELS.recherches.push(q);
  if (/introuvable/.test(q)) return repJson(200, { videos: [] });
  const base = PEXELS.recherches.length * 10;
  return repJson(200, { videos: [1, 2, 3].map((k) => ({ id: base + k, width: 1080, height: 1920, duration: 12, url: 'https://www.pexels.com/video/' + (base + k), image: 'https://images.pexels.com/x.jpg', user: { name: 'Auteur ' + k }, video_files: [{ quality: 'hd', file_type: 'video/mp4', width: 1080, height: 1920, link: 'https://videos.pexels.com/video-files/' + (base + k) + '/hd_1080_1920.mp4' }, { quality: 'uhd', file_type: 'video/mp4', width: 2160, height: 3840, link: 'https://videos.pexels.com/video-files/' + (base + k) + '/uhd.mp4' }] })) });
});

/* ── GitHub simulé : on garde les lancements de montage ── */
const GH = { montages: [] };
G.forcer(async (url, o) => {
  if (/montage\.yml\/dispatches$/.test(url)) { GH.montages.push(JSON.parse(o.body).inputs); return { ok: true, status: 204, text: async () => '' }; }
  return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'Not Found' }) };
});

/* ── le stockage simulé ── */
const STOCK = { envoyes: [], effaces: [], msgEnvoyes: [], msgEffaces: [], arrives: new Set(), copies: [], copieRatee: false, deposes: [] };
ST.forcer(async (url, o) => {
  const json = (d) => ({ ok: true, status: 200, text: async () => JSON.stringify(d) });
  // un petit fichier déposé par la tour (le portrait d'un personnage créé par l'IA)
  if (/\/object\/studio\/crea\//.test(url) && o.method === 'POST') { const c = url.split('/object/studio/')[1]; STOCK.deposes.push({ chemin: c, type: o.headers['Content-Type'], taille: o.body.length }); STOCK.arrives.add(c); return json({ Key: 'studio/' + c }); }
  // une copie d'un espace à l'autre (une vidéo du studio de Louis envoyée dans une conversation) ; elle peut rater
  if (/\/object\/copy$/.test(url)) {
    const b = JSON.parse(o.body);
    STOCK.copies.push(b);
    if (STOCK.copieRatee) return { ok: false, status: 400, text: async () => JSON.stringify({ statusCode: '400', error: 'InvalidRequest', message: 'copie impossible' }) };
    STOCK.arrives.add(b.destinationKey);
    return json({ Key: b.destinationBucket + '/' + b.destinationKey });
  }
  // l'espace de la messagerie : les liens d'envoi, les fichiers arrivés (STOCK.arrives), les liens de lecture, le ménage
  if (/\/object\/upload\/sign\/messages\//.test(url)) { const c = url.split('/object/upload/sign/messages/')[1]; STOCK.msgEnvoyes.push(c); return json({ url: '/object/upload/sign/messages/' + c + '?token=env' }); }
  if (/\/object\/sign\/messages$/.test(url)) return json(JSON.parse(o.body).paths.map((p) => ({ path: p, signedURL: '/object/sign/messages/' + p + '?token=lu' })));
  if (/\/object\/list\/messages$/.test(url)) { const b = JSON.parse(o.body); return json(STOCK.arrives.has(b.prefix + '/' + b.search) ? [{ name: b.search }] : []); }
  if (/\/object\/messages$/.test(url) && o.method === 'DELETE') { STOCK.msgEffaces.push.apply(STOCK.msgEffaces, JSON.parse(o.body).prefixes); return json([]); }
  if (/\/object\/list\/studio$/.test(url)) { const b = JSON.parse(o.body); return json(b.search && STOCK.arrives.has(b.prefix + '/' + b.search) ? [{ name: b.search }] : []); }
  if (/\/object\/upload\/sign\//.test(url)) { STOCK.envoyes.push(url.split('/object/upload/sign/studio/')[1]); return json({ url: '/object/upload/sign/studio/x?token=abc' }); }
  if (/\/object\/sign\/studio$/.test(url)) return json(JSON.parse(o.body).paths.map((p) => ({ path: p, signedURL: '/object/sign/studio/' + p + '?token=t' })));
  if (/\/object\/sign\/studio\//.test(url)) return json({ signedURL: '/object/sign/studio/' + url.split('/object/sign/studio/')[1] + '?token=t' });
  if (/\/object\/studio$/.test(url) && o.method === 'DELETE') { STOCK.effaces.push.apply(STOCK.effaces, JSON.parse(o.body).prefixes); return json([]); }
  return json({});
});

/* ── upload-post simulé ── */
const UP = { envois: [], suivis: 0 };
P.forcer(async (url, o) => {
  const t = (code, d) => ({ ok: code < 300, status: code, text: async () => JSON.stringify(d) });
  if (/\/uploadposts\/users\/generate-jwt$/.test(url)) return t(200, { success: true, access_url: 'https://app.upload-post.com/connect?jwt=abc', duration: '48h' });
  if (/\/uploadposts\/users$/.test(url) && o.method === 'GET') return o.headers.Authorization === 'Apikey up-mauvaise-cle-0123456789' ? t(401, { message: 'Invalid API key' }) : t(200, { success: true, plan: 'free', limit: 2, profiles: [{ username: 'studio', display_name: 'Studio', social_accounts: { tiktok: '', youtube: { display_name: 'Ma chaîne', handle: '@machaine' }, instagram: null } }] });
  if (/\/uploadposts\/users$/.test(url) && o.method === 'POST') return t(201, { success: true });
  if (/\/upload$/.test(url)) { const f = o.body; UP.envois.push({ user: f.get('user'), plateformes: f.getAll('platform[]'), video: f.get('video'), titre: f.get('title'), yt: f.get('youtube_title'), confidentialite: f.get('privacyStatus'), requete: f.get('request_id') }); return t(200, { success: true, request_id: f.get('request_id') }); }
  if (/\/uploadposts\/status/.test(url)) { UP.suivis++; return t(200, UP.suivis < 2 ? { status: 'in_progress', results: [] } : { status: 'completed', completed: 1, total: 1, results: [{ platform: 'youtube', success: true, message: 'Published', post_url: 'https://youtube.com/shorts/abc' }] }); }
  return t(404, { message: 'inconnu' });
});

/* ── fal simulé : la file d'attente (envoyer, revenir voir deux fois, prendre le résultat), des images et des vidéos ;
   une image peut rater chez fal, ou revenir écartée par le filtre ── */
const FAL = require('../lib/createurs/fal');
const IA = require('../lib/createurs/ia');
IA.reglerAttente(0);
const FALM = { envois: [], vus: {}, refuse: false, credit: false, erreurs: {}, filtre: {}, cles: [], ailleurs: [], voix: [], directes: [], voixRatees: {}, medias: [] };
FAL.forcer(async (url, o) => {
  // un fichier créé chez fal, rapatrié par la tour : son CDN, sans la clé
  if (/(^|\.)fal\.media$/.test(new URL(url).hostname)) { FALM.medias.push({ url, cle: (o.headers || {}).Authorization || null }); return { ok: true, status: 200, arrayBuffer: async () => Buffer.from('jpeg du portrait') }; }
  const k = String(o.headers.Authorization || '').replace(/^Key /, '');
  FALM.cles.push(k);
  const u = new URL(url);
  if (['queue.fal.run', 'api.fal.ai', 'fal.run'].indexOf(u.hostname) < 0) FALM.ailleurs.push(url);
  if (FALM.refuse || /mauvaise/.test(k)) return repJson(401, { detail: 'Invalid key' });
  if (u.hostname === 'api.fal.ai') return repJson(200, { prices: [{ endpoint_id: u.searchParams.get('endpoint_id'), unit_price: 0.008, unit: 'megapixels', currency: 'USD' }] });
  if (FALM.credit) return repJson(403, { detail: 'User is locked. Reason: Exhausted balance. Top up your balance at fal.ai/dashboard/billing.' });
  // les demandes directes (fal.run) : une phrase dite par la voix naturelle, ou une image créée pour une phrase
  if (u.hostname === 'fal.run') {
    const modele = u.pathname.slice(1), corps = JSON.parse(o.body);
    if (/elevenlabs\/tts\//.test(modele)) {
      FALM.voix.push({ modele, corps, cycle: o.headers['X-Fal-Object-Lifecycle-Preference'] });
      const rate = Object.keys(FALM.voixRatees).find((x) => corps.text.includes(x) && FALM.voixRatees[x] > 0);
      if (rate) { FALM.voixRatees[rate]--; return repJson(422, { detail: [{ msg: 'Text could not be synthesized' }] }); }
      return repJson(200, { audio: { url: 'https://v3.fal.media/files/a/voix-' + FALM.voix.length + '.mp3', content_type: 'audio/mpeg' } });
    }
    FALM.directes.push({ modele, corps });
    return repJson(200, { images: [{ url: 'https://v3.fal.media/files/i/d' + FALM.directes.length + '.jpg', width: 1088, height: 1920 }], has_nsfw_concepts: [false] });
  }
  if (o.method === 'POST') {
    const modele = u.pathname.slice(1);
    const id = 'req-' + (FALM.envois.length + 1);
    FALM.envois.push({ id, modele, corps: JSON.parse(o.body), cycle: o.headers['X-Fal-Object-Lifecycle-Preference'] });
    const base = 'https://queue.fal.run/' + modele.split('/').slice(0, 2).join('/') + '/requests/' + id;
    return repJson(200, { request_id: id, status_url: base + '/status', response_url: base, cancel_url: base + '/cancel' });
  }
  const m = /\/requests\/([^/]+?)(\/status)?$/.exec(u.pathname);
  const env = m && FALM.envois.find((x) => x.id === m[1]);
  if (!env) return repJson(404, { detail: 'Request not found' });
  const marque = (table) => { const t = Object.keys(table).find((x) => env.corps.prompt.includes(x) && table[x] > 0); if (t) table[t]--; return !!t; };
  if (m[2]) {
    FALM.vus[env.id] = (FALM.vus[env.id] || 0) + 1;
    if (FALM.vus[env.id] < 2) return repJson(200, { status: 'IN_QUEUE', queue_position: 2 });
    if (marque(FALM.erreurs)) return repJson(200, { status: 'COMPLETED', error: 'Runner crashed', error_type: 'runner_error' });
    return repJson(200, { status: 'COMPLETED' });
  }
  if (/image-to-video|mmaudio/.test(env.modele)) return repJson(200, { video: { url: 'https://v3b.fal.media/files/v/' + env.id + '.mp4', content_type: 'video/mp4', file_size: 2e6 } });
  if (/\/music\//.test(env.modele)) return repJson(200, { audio: { url: 'https://v3b.fal.media/files/a/' + env.id + '.mp3', content_type: 'audio/mpeg' } });
  return repJson(200, { images: [{ url: 'https://v3.fal.media/files/i/' + env.id + '.jpg', width: 1088, height: 1920, content_type: 'image/jpeg' }], has_nsfw_concepts: [marque(FALM.filtre)], seed: env.corps.seed, prompt: env.corps.prompt });
});

/* ── de fausses requêtes HTTP ── */
let COOKIE = null;
async function api(methode, corps, opts) {
  opts = opts || {};
  const headers = { host: 'tour.test', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/605.1', 'x-real-ip': opts.ip || '81.1.2.3' };
  if (methode === 'POST') { headers.origin = opts.origine || 'https://tour.test'; headers['content-type'] = 'application/json'; }
  const ck = opts.cookie !== undefined ? opts.cookie : COOKIE;
  if (ck) headers.cookie = 'autre=1; __Host-studio=' + ck;
  if (opts.auth) headers.authorization = opts.auth;
  const req = { method: methode, headers, query: methode === 'GET' ? corps : undefined, body: methode === 'POST' ? corps : undefined, url: '/api/studio' };
  let code = 0, txt = '', cookies = [];
  const res = { setHeader(k, v) { if (k === 'Set-Cookie') cookies = [].concat(v); }, getHeader(k) { return k === 'Set-Cookie' ? cookies : undefined; }, end(t) { txt = t; }, set statusCode(c) { code = c; }, get statusCode() { return code; } };
  await studio(req, res);
  const c = cookies.map((x) => /^__Host-studio=([^;]*)/.exec(x)).filter(Boolean).pop();
  if (c && opts.garder !== false) COOKIE = c[1] || null;
  return { code, d: JSON.parse(txt || '{}'), cookie: c ? c[1] : undefined, cookies };
}
async function appelUsine(methode, corps) {
  const req = { method: methode, headers: { 'x-usine': process.env.HQ_USINE_SECRET }, query: methode === 'GET' ? corps : undefined, body: methode === 'POST' ? corps : undefined, url: '/api/usine' };
  let code = 0, txt = '';
  const res = { setHeader() {}, end(t) { txt = t; }, set statusCode(c) { code = c; }, get statusCode() { return code; } };
  await usine(req, res);
  return { code, d: JSON.parse(txt || '{}') };
}
// fait avancer une vidéo jusqu'à un statut (ou s'arrête au bout de n étapes)
async function jusqua(id, statuts, n) {
  let v;
  for (let i = 0; i < (n || 12); i++) {
    const r = await api('POST', { op: 'avancer', id });
    assert.strictEqual(r.code, 200, 'avancer répond : ' + JSON.stringify(r.d));
    v = r.d.video;
    if ([].concat(statuts).indexOf(v.status) >= 0) return v;
  }
  return v;
}

(async function () {
  // 1. le coffre : une clé chiffrée se relit, liée à son compte ; un autre secret ne la relit pas
  const b = SEC.chiffrer('sk-ant-api03-secret', 'claude:1');
  assert.ok(!JSON.stringify(b).includes('secret'), 'la clé n\'apparaît pas en clair');
  assert.strictEqual(SEC.dechiffrer(b, 'claude:1'), 'sk-ant-api03-secret', 'la clé se relit');
  assert.strictEqual(SEC.dechiffrer(b, 'claude:2'), null, 'pas sur un autre compte');
  assert.strictEqual(SEC.dechiffrer(Object.assign({}, b, { ct: Buffer.from('autre chose').toString('base64') }), 'claude:1'), null, 'une clé modifiée ne se relit pas');
  const avant = process.env.CRON_SECRET; process.env.CRON_SECRET = 'un-autre-secret-de-cron-tout-aussi-long-que-le-premier';
  assert.strictEqual(SEC.dechiffrer(b, 'claude:1'), null, 'un autre secret : la clé est à recoller');
  assert.strictEqual(SEC.lisible(b), false);
  process.env.CRON_SECRET = avant;

  // 2. les réglages passent au tamis
  const r0 = C.nettoyerReglages({ budget_jour: 999, langues: ['en', 'zz', 'en'], langue_source: 'es', chaine: { sujets: '<script>x</script>beauté' }, voix: { en: 'bf_emma', fr: 'pas-une-voix' }, pilote: { videos_jour: 50, heure: -3 }, publication: { en: { profil: 'studio', plateformes: ['tiktok', 'myspace'] }, fr: { profil: 'x y', plateformes: ['youtube'] } }, fuseau: 'Mars/Olympus' });
  assert.strictEqual(r0.budget_jour, 200, 'budget plafonné à 200 $ par jour');
  assert.deepStrictEqual(r0.langues, ['es', 'en'], 'langues connues, sans doublon, la principale en tête');
  assert.ok(!/script/.test(r0.chaine.sujets), 'pas de balise');
  assert.strictEqual(r0.voix.en, 'bf_emma'); assert.ok(!r0.voix.fr, 'une voix inconnue est ignorée');
  assert.strictEqual(C.voixDe(r0, 'en').kokoro, 'en-gb', 'voix britannique, anglais britannique');
  assert.deepStrictEqual([r0.pilote.videos_jour, r0.pilote.heure], [5, 0], 'pilote borné');
  assert.deepStrictEqual([r0.publication.en.profil, r0.publication.en.plateformes, r0.publication.en.mode], ['studio', ['tiktok'], 'bouton'], 'plateformes connues seulement, publiées d\'un bouton par défaut');
  assert.deepStrictEqual([r0.publication.en.fuseau, r0.publication.en.heure, r0.publication.en.depuis], ['America/New_York', 18, null], 'l\'heure de grande écoute du pays visé');
  assert.deepStrictEqual([r0.publication.fr.profil, r0.publication.fr.plateformes, r0.publication.fr.mode], ['', [], 'bouton'], 'un profil invalide ne publie nulle part');
  assert.strictEqual(r0.fuseau, 'Europe/Paris', 'un fuseau inconnu est ignoré');

  // 3. Louis crée le compte de Léa : un lien d'invitation, jamais gardé
  const cree = await ADM.agir(db, 'crea_creer', { prenom: 'Léa' });
  assert.strictEqual(cree.identifiant, 'lea', 'identifiant tiré du prénom, sans accent');
  assert.ok(/^[A-Za-z0-9_-]{30,}$/.test(cree.code), 'un code d\'invitation long');
  const lea0 = await db.one('hq_createurs', { eq: { identifiant: 'lea' } });
  assert.notStrictEqual(lea0.invitation, cree.code, 'seule son empreinte est gardée');
  assert.strictEqual((await ADM.agir(db, 'crea_creer', { prenom: 'Léa' })).identifiant, 'lea2', 'un second « Léa » a un identifiant libre');
  await ADM.agir(db, 'crea_supprimer', { id: (await db.one('hq_createurs', { eq: { identifiant: 'lea2' } })).id });

  // 4. elle ouvre son lien et choisit son mot de passe
  let r = await api('GET', { op: 'invitation', code: 'pas-le-bon-code-0123456789abcdef' });
  assert.strictEqual(r.code, 404, 'un faux lien ne mène nulle part');
  r = await api('GET', { op: 'invitation', code: cree.code });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.prenom, 'Léa'); assert.strictEqual(r.d.nouveau, true);
  r = await api('POST', { op: 'invitation', code: cree.code, mdp: 'court' });
  assert.strictEqual(r.code, 400, 'mot de passe trop court refusé');
  r = await api('POST', { op: 'invitation', code: cree.code, mdp: 'mes vidéos du dimanche' });
  assert.strictEqual(r.code, 200, 'compte ouvert');
  assert.ok(COOKIE && r.cookies[0].includes('HttpOnly') && r.cookies[0].includes('Secure') && r.cookies[0].includes('SameSite=Lax'), 'session : cookie protégé');
  r = await api('POST', { op: 'invitation', code: cree.code, mdp: 'une autre phrase longue' }, { cookie: null, garder: false });
  assert.strictEqual(r.code, 404, 'le lien ne sert qu\'une fois');
  r = await api('GET', { op: 'etat' });
  assert.strictEqual(r.d.connecte, true); assert.strictEqual(r.d.moi.prenom, 'Léa');
  assert.ok(!JSON.stringify(r.d).includes('"mdp"') && !JSON.stringify(r.d).includes('invitation"'), 'ni mot de passe ni invitation dans la page');
  assert.strictEqual(r.d.catalogue.usine, true, 'l\'usine est branchée'); assert.strictEqual(r.d.catalogue.images, true);
  assert.strictEqual(r.d.moi.equipe.plume.prenom, 'Inès', 'son équipe par défaut');

  // 5. ses réglages, son équipe
  r = await api('POST', { op: 'reglages', reglages: { chaine: { nom: 'Le ciel et nous', sujets: 'La science du quotidien', public: '18-30 ans' }, langues: ['fr', 'en'], couleur: '#22d3ee', theme: { accent: '#ec4899', mode: 'clair' } } });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.d.moi.reglages.langues, ['fr', 'en']); assert.strictEqual(r.d.moi.reglages.couleur, '#22D3EE');
  r = await api('POST', { op: 'equipe', equipe: { plume: { prenom: 'Zoé', couleur: '#00ff88', consignes: 'Tutoie et sois drôle' }, inconnu: { prenom: 'X' } } });
  assert.strictEqual(r.d.moi.equipe.plume.prenom, 'Zoé'); assert.strictEqual(r.d.moi.equipe.plume.couleur, '#00FF88'); assert.ok(!r.d.moi.equipe.inconnu, 'un rôle inconnu est ignoré');

  // 6. sans clé, rien ne se paie ; avec une fausse clé, refus clair ; la vraie est rangée chiffrée
  r = await api('POST', { op: 'idees', theme: 'le ciel' });
  assert.strictEqual(r.code, 402, 'sans clé : refus'); assert.ok(/clé Claude/.test(r.d.erreur));
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-admin01-abcdefghijklmnopqrstuvwxyz' });
  assert.strictEqual(r.code, 400); assert.ok(/administration/.test(r.d.erreur));
  r = await api('POST', { op: 'cle_claude', cle: 'bonjour' });
  assert.strictEqual(r.code, 400);
  CLAUDE.refusee = true;
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-api03-cle-refusee-abcdefghijklmnop' });
  assert.strictEqual(r.code, 400); assert.ok(/reconnaît pas/.test(r.d.erreur));
  CLAUDE.refusee = false;
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-api03-la-bonne-cle-de-lea-0123456789' });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.moi.connexions.claude.branchee, true); assert.strictEqual(r.d.moi.connexions.claude.fin, '6789');
  let lea = await db.one('hq_createurs', { eq: { identifiant: 'lea' } });
  assert.ok(!JSON.stringify(lea.secrets).includes('la-bonne-cle'), 'la clé est chiffrée en base');

  // 7. Maya propose des idées, sur la clé de Léa
  r = await api('POST', { op: 'idees', theme: 'le ciel' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.idees.length, 5);
  assert.strictEqual(CLAUDE.cles[CLAUDE.cles.length - 1], 'sk-ant-api03-la-bonne-cle-de-lea-0123456789', 'appel fait avec SA clé');
  assert.strictEqual(r.d.moi.idees.length, 5);
  assert.ok(r.d.moi.depense.jour > 0, 'la dépense du jour est comptée');
  r = await api('POST', { op: 'idee_oublier', id: r.d.idees[4].id });
  assert.strictEqual(r.d.moi.idees.length, 4);

  // 8. une vidéo : écriture, note trop basse, réécriture, nouvelle note, relecture
  r = await api('POST', { op: 'creer', sujet: 'ab' });
  assert.strictEqual(r.code, 400, 'une idée trop courte');
  r = await api('POST', { op: 'creer', idee_id: (await db.one('hq_createurs', { eq: { identifiant: 'lea' } })).idees[0].id });
  assert.strictEqual(r.code, 200); const vid = r.d.video.id;
  assert.strictEqual(r.d.video.status, 'ecriture'); assert.deepStrictEqual(r.d.video.langues, ['fr', 'en']);
  assert.strictEqual((await db.one('hq_createurs', { eq: { identifiant: 'lea' } })).idees.length, 3, 'l\'idée choisie quitte la liste');
  let v = await jusqua(vid, 'relecture');
  assert.strictEqual(v.status, 'relecture', 'le script attend Léa');
  const ecritures = CLAUDE.appels.filter((x) => x.outil === 'ecrire_script').length, notes = CLAUDE.appels.filter((x) => x.outil === 'noter_script').length;
  assert.deepStrictEqual([ecritures, notes], [2, 2], 'écrit, noté 6,2, réécrit, noté 8,6');
  assert.strictEqual(v.critique.note, 8.6); assert.strictEqual(v.script.beats.length, 9);
  assert.deepStrictEqual(v.script.hashtags, ['science', 'ciel', 'leciel'], 'hashtags nettoyés');
  assert.ok(CLAUDE.appels.find((x) => x.outil === 'ecrire_script').model === 'claude-sonnet-5-5', 'qualité équilibrée : le modèle moyen écrit');
  assert.ok(CLAUDE.appels.find((x) => x.outil === 'noter_script').model === 'claude-haiku-5-5', 'le petit modèle note');
  assert.ok(v.cout_usd > 0, 'le coût de la vidéo est suivi');

  // 9. elle retouche une phrase et valide ; Nora écrit l'anglais ; Lou choisit les images et lance le montage
  const beats = v.script.beats.map((x, i) => (i === 1 ? Object.assign({}, x, { voix: 'Ma phrase à *moi*, bien plus courte.' }) : x));
  r = await api('POST', { op: 'modifier', id: vid, script: { titre: 'Mon titre', beats } });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.video.script.beats[1].voix, 'Ma phrase à *moi*, bien plus courte.'); assert.strictEqual(r.d.video.titre, 'Mon titre');
  r = await api('POST', { op: 'valider', id: vid });
  assert.strictEqual(r.d.video.status, 'langues');
  v = await jusqua(vid, 'fabrication');
  assert.strictEqual(v.status, 'fabrication', 'montage lancé');
  assert.strictEqual(v.traductions.en.beats.length, 9, 'la version anglaise a toutes ses phrases');
  assert.strictEqual(v.plan.clips.length, 9); assert.strictEqual(v.plan.clips[3].requete, 'sky timelapse', 'une image introuvable : l\'image générale du sujet à la place');
  assert.ok(v.plan.clips[0].url.indexOf('https://videos.pexels.com/') === 0 && v.plan.clips[0].h === 1920, 'une vidéo verticale proche du 1080 x 1920');
  assert.strictEqual(new Set(v.plan.clips.filter(Boolean).map((x) => x.url)).size, 9, 'jamais deux fois la même vidéo');
  assert.ok(PEXELS.recherches.indexOf('sky timelapse') >= 0, 'secours : l\'image générale du sujet');
  assert.deepStrictEqual(GH.montages.map((x) => x.langue).sort(), ['en', 'fr'], 'un montage par langue');
  assert.ok(!JSON.stringify(v).includes('"jeton"'), 'la page ne voit jamais le jeton du montage');

  // 10. l'usine vient chercher sa commande, envoie ses fichiers, rend compte
  let u = await appelUsine('GET', { op: 'montage', video: String(vid), langue: 'en' });
  assert.strictEqual(u.code, 200);
  assert.strictEqual(u.d.voix.voix, 'af_heart'); assert.strictEqual(u.d.texte.beats.length, 9); assert.strictEqual(u.d.texte.beats[0].voix, 'English sentence 1 that says the same thing.');
  assert.strictEqual(u.d.plan.couleur, '#22D3EE'); assert.strictEqual(u.d.plan.clips.length, 9); assert.ok(!('auteur' in u.d.plan.clips[0]), 'l\'usine ne reçoit que ce qu\'il lui faut'); assert.strictEqual(u.d.format.duree_min, 0);
  const jetonEn = u.d.jeton;
  u = await appelUsine('POST', { op: 'montage_televerser', video: vid, langue: 'en', jeton: 'mauvais', fichiers: [{ nom: 'video.mp4', taille: 1000 }] });
  assert.strictEqual(u.code, 409, 'un vieux jeton ne téléverse rien');
  u = await appelUsine('POST', { op: 'montage_televerser', video: vid, langue: 'en', jeton: jetonEn, fichiers: [{ nom: '../../etc.mp4', taille: 1 }] });
  assert.strictEqual(u.code, 400, 'pas d\'autre fichier que les trois prévus');
  u = await appelUsine('POST', { op: 'montage_televerser', video: vid, langue: 'en', jeton: jetonEn, fichiers: [{ nom: 'video.mp4', taille: 5e6 }, { nom: 'vignette.jpg', taille: 1e5 }, { nom: 'sous-titres.srt', taille: 900 }] });
  assert.strictEqual(u.code, 200); assert.ok(u.d.urls['video.mp4']);
  assert.ok(STOCK.envoyes.indexOf('crea/' + lea.id + '/' + vid + '/en/video.mp4') >= 0, 'rangée sous crea/<compte>/<vidéo>/<langue>/');
  u = await appelUsine('POST', { op: 'montage_fini', video: vid, langue: 'en', jeton: jetonEn, ok: true, duree: 41.2, taille: 5e6, fichiers: ['video.mp4', 'vignette.jpg', 'sous-titres.srt'] });
  assert.strictEqual(u.code, 200); assert.strictEqual(u.d.prete, false, 'une langue sur deux');
  const jetonFr = (await appelUsine('GET', { op: 'montage', video: String(vid), langue: 'fr' })).d.jeton;
  u = await appelUsine('POST', { op: 'montage_fini', video: vid, langue: 'fr', jeton: jetonFr, ok: true, duree: 44, fichiers: ['video.mp4', 'vignette.jpg', 'sous-titres.srt'] });
  assert.strictEqual(u.d.prete, true, 'les deux langues : la vidéo est prête');
  r = await api('GET', { op: 'video', id: String(vid) });
  assert.strictEqual(r.d.video.status, 'prete');
  assert.ok(r.d.video.liens.fr['video.mp4'] && r.d.video.liens.fr.telecharger.includes('download='), 'lire et télécharger');
  r = await api('GET', { op: 'videos' });
  assert.ok(r.d.videos[0].vignette, 'la liste montre la vignette'); assert.strictEqual(r.d.videos[0].accroche, 'Le ciel n\'est *pas* bleu');

  // 11. elle retouche le texte publié, puis Sacha publie sur YouTube par upload-post
  r = await api('POST', { op: 'modifier', id: vid, langue: 'fr', texte: { titre: 'Le ciel', description: 'Tu le savais ?', hashtags: '#ciel #science' } });
  assert.strictEqual(r.d.video.publication.fr.texte.description, 'Tu le savais ?');
  r = await api('POST', { op: 'publier', id: vid });
  assert.strictEqual(r.code, 400, 'sans upload-post : publier à la main');
  r = await api('POST', { op: 'uploadpost', cle: 'up-mauvaise-cle-0123456789' });
  assert.strictEqual(r.code, 400);
  r = await api('POST', { op: 'uploadpost', cle: 'up-bonne-cle-0123456789abcdef' });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.moi.connexions.uploadpost.profils[0].comptes.youtube.nom, 'Ma chaîne');
  r = await api('POST', { op: 'uploadpost_connecter', profil: 'studio' });
  assert.ok(/^https:\/\/app\.upload-post\.com\//.test(r.d.url), 'le lien pour relier ses comptes');
  r = await api('POST', { op: 'reglages', reglages: { publication: { fr: { profil: 'studio', plateformes: ['youtube'] } }, visibilite: { youtube: 'unlisted' } } });
  r = await api('POST', { op: 'publier', id: vid });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.status, 'publication');
  // entre deux suivis, Sacha attend une minute : le test avance l'horloge
  for (let i = 0; i < 6 && v.status !== 'publiee'; i++) {
    const f = await db.one('hq_crea_videos', { eq: { id: vid } });
    await db.update('hq_crea_videos', { etape: Object.assign({}, f.etape, { attendre_jusqu: null }) }, { eq: { id: vid } });
    v = (await api('POST', { op: 'avancer', id: vid })).d.video;
  }
  assert.strictEqual(v.status, 'publiee', 'publiée');
  assert.ok(UP.suivis >= 2, 'suivie jusqu\'au bout');
  assert.strictEqual(UP.envois.length, 1); const env1 = UP.envois[0];
  assert.deepStrictEqual([env1.user, env1.plateformes.join(), env1.confidentialite], ['studio', 'youtube', 'unlisted']);
  assert.ok(/^https:\/\/.*crea\/\d+\/\d+\/fr\/video\.mp4/.test(env1.video), 'upload-post va chercher la vidéo par un lien signé');
  assert.ok(env1.titre.includes('Tu le savais ?') && env1.titre.includes('#ciel'), 'le texte retouché part');
  assert.strictEqual(v.publication.fr.plateformes.youtube.lien, 'https://youtube.com/shorts/abc');
  r = await api('POST', { op: 'marquer_publiee', id: vid, langue: 'en', plateforme: 'tiktok', lien: 'javascript:alert(1)' });
  assert.strictEqual(r.d.video.publication.en.plateformes.tiktok.etat, 'manuelle'); assert.strictEqual(r.d.video.publication.en.plateformes.tiktok.lien, null, 'un faux lien n\'est pas gardé');

  // 12. le budget du jour : un appel trop cher n'a pas lieu ; elle monte son budget, l'équipe reprend
  await api('POST', { op: 'reglages', reglages: { budget_jour: 0.05, qualite: 'premium', langues: ['fr'] } });
  const nAvant = CLAUDE.appels.length;
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi la mer est salée', langues: ['fr'] });
  const vid2 = r.d.video.id;
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.strictEqual(v.etape.bloque, 'budget', 'budget du jour atteint'); assert.strictEqual(CLAUDE.appels.length, nAvant, 'aucun appel payé');
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.strictEqual(CLAUDE.appels.length, nAvant, 'toujours en attente');
  await api('POST', { op: 'reglages', reglages: { budget_jour: 2 } });
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.ok(!v.etape.bloque && v.script.beats, 'budget monté : l\'écriture reprend');
  assert.strictEqual(CLAUDE.appels[CLAUDE.appels.length - 1].model, 'claude-opus-5-5', 'qualité premium : le meilleur modèle écrit');

  // 13. une clé refusée en route : la vidéo attend, puis repart avec la nouvelle clé
  CLAUDE.refusee = true;
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.strictEqual(v.etape.bloque, 'cle'); assert.ok(/refuse ta clé/.test(v.etape.erreur));
  assert.strictEqual((await api('GET', { op: 'moi' })).d.moi.connexions.claude.etat, 'refusee', 'la clé est marquée refusée');
  CLAUDE.refusee = false;
  await dormir(5);
  await api('POST', { op: 'cle_claude', cle: 'sk-ant-api03-nouvelle-cle-de-lea-987654321' });
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.ok(!v.etape.bloque, 'nouvelle clé : l\'équipe reprend');
  // plus de crédit : même chose, avec le lien pour en ajouter
  CLAUDE.sansCredit = true;
  await db.update('hq_crea_videos', { etape: { quoi: 'critique' }, status: 'ecriture' }, { eq: { id: vid2 } });
  v = (await api('POST', { op: 'avancer', id: vid2 })).d.video;
  assert.strictEqual(v.etape.bloque, 'credit'); assert.ok(/crédit/.test(v.etape.erreur));
  CLAUDE.sansCredit = false;
  r = await api('POST', { op: 'reprendre', id: vid2 });
  v = await jusqua(vid2, 'relecture');
  assert.strictEqual(v.status, 'relecture', 'reprise après le crédit');

  // 14. les dépenses : chaque appel réservé à son prix maximum puis ramené au prix réel
  lea = await db.one('hq_createurs', { eq: { identifiant: 'lea' } });
  const jour = C.jourDe(lea);
  const total = Number(lea.couts.jours[jour]);
  const videos = await db.select('hq_crea_videos', { eq: { createur_id: lea.id } });
  assert.ok(total > 0 && total < 1, 'dépense du jour réaliste : ' + total);
  assert.ok(Math.abs(Number(lea.couts.mois[jour.slice(0, 7)]) - total) < 1e-6, 'le mois suit le jour');
  assert.ok(videos.reduce((s, x) => s + Number(x.cout_usd), 0) <= total + 1e-6, 'les coûts des vidéos sont dans la dépense (les idées en plus)');

  // 15. réécrire avec sa consigne, archiver, supprimer (et ses fichiers)
  r = await api('POST', { op: 'reecrire', id: vid2, consigne: 'Plus drôle, et commence par le chiffre' });
  assert.strictEqual(r.d.video.status, 'ecriture'); assert.strictEqual(r.d.video.etape.consigne, 'Plus drôle, et commence par le chiffre');
  v = await jusqua(vid2, 'relecture');
  assert.strictEqual(v.status, 'relecture', 'réécrit avec sa consigne, puis relu une fois');
  r = await api('POST', { op: 'archiver', id: vid2 });
  assert.strictEqual(r.d.video.status, 'archivee');
  r = await api('POST', { op: 'supprimer', id: vid });
  assert.strictEqual(r.d.supprimee, true);
  assert.ok(STOCK.effaces.indexOf('crea/' + lea.id + '/' + vid + '/fr/video.mp4') >= 0, 'les fichiers partent avec la vidéo');

  // 16. les portes : une autre créatrice ne voit rien de Léa ; une autre origine ne fait rien ; les essais sont comptés
  const coLea = COOKIE;
  const sam = await ADM.agir(db, 'crea_creer', { prenom: 'Samia' });
  COOKIE = null;
  r = await api('POST', { op: 'invitation', code: sam.code, mdp: 'le studio de samia 2026' });
  assert.strictEqual(r.code, 200);
  r = await api('GET', { op: 'video', id: String(vid2) });
  assert.strictEqual(r.code, 404, 'la vidéo de Léa est introuvable pour Samia');
  r = await api('POST', { op: 'supprimer', id: vid2 });
  assert.strictEqual(r.code, 404, 'et Samia ne peut pas la supprimer');
  assert.strictEqual((await api('GET', { op: 'videos' })).d.videos.length, 0);
  COOKIE = coLea;
  r = await api('POST', { op: 'reglages', reglages: { budget_jour: 10 } }, { origine: 'https://pirate.test' });
  assert.strictEqual(r.code, 403, 'une autre origine est refusée');
  r = await api('GET', { op: 'videos' }, { cookie: 'faux.jeton.signature0123456789abcdef' });
  assert.strictEqual(r.code, 401, 'un faux cookie ne passe pas');
  let dernier;
  for (let i = 0; i < 6; i++) dernier = await api('POST', { op: 'connexion', identifiant: 'lea', mdp: 'mauvais mot de passe ' + i }, { cookie: null, garder: false, ip: '5.6.7.8' });
  assert.strictEqual(dernier.code, 429, 'trop d\'essais : on attend');
  r = await api('POST', { op: 'connexion', identifiant: 'lea', mdp: 'mes vidéos du dimanche' }, { cookie: null, ip: '9.9.9.9' });
  assert.strictEqual(r.code, 200, 'le bon mot de passe d\'ailleurs passe');
  const coAvant = COOKIE;
  await ADM.agir(db, 'crea_statut', { id: lea.id, statut: 'suspendue' });
  r = await api('GET', { op: 'videos' });
  assert.strictEqual(r.code, 401, 'compte en pause : déconnectée');
  await ADM.agir(db, 'crea_statut', { id: lea.id, statut: 'active' });
  r = await api('GET', { op: 'videos' }, { cookie: coAvant });
  assert.strictEqual(r.code, 401, 'la pause a fermé ses anciennes sessions');
  r = await api('POST', { op: 'connexion', identifiant: 'lea', mdp: 'mes vidéos du dimanche' }, { cookie: null, ip: '9.9.9.10' });
  assert.strictEqual(r.code, 200, 'réactivée, elle se reconnecte');
  r = await api('POST', { op: 'mdp', ancien: 'mes vidéos du dimanche', nouveau: 'un nouveau mot de passe long' });
  assert.strictEqual(r.code, 200);
  r = await api('POST', { op: 'deconnexion', partout: true });
  r = await api('GET', { op: 'etat' });
  assert.strictEqual(r.d.connecte, false, 'déconnectée partout');

  // 17. le pilote automatique : à son heure, une vidéo du jour, sans relecture si elle l'a choisi ; le passage régulier avance tout
  r = await api('POST', { op: 'connexion', identifiant: 'lea', mdp: 'un nouveau mot de passe long' }, { cookie: null, ip: '9.9.9.11' });
  await api('POST', { op: 'reglages', reglages: { pilote: { actif: true, videos_jour: 1, heure: 0, relire: false, publier: false }, qualite: 'eco', budget_jour: 1, langues: ['fr'] } });
  let t = await api('GET', {}, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  assert.strictEqual(t.code, 200, 'le cron passe'); assert.ok(t.d.journal.some((x) => /pilote : vidéo \d+ lancée/.test(x)), 'le pilote lance la vidéo du jour : ' + JSON.stringify(t.d.journal));
  const auto = (await db.select('hq_crea_videos', { eq: { createur_id: lea.id, auto: true } }))[0];
  assert.ok(auto, 'une vidéo du pilote');
  for (let i = 0; i < 6; i++) await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  const auto2 = await db.one('hq_crea_videos', { eq: { id: auto.id } });
  assert.ok(['fabrication', 'prete'].indexOf(auto2.status) >= 0, 'sans relecture, le pilote va jusqu\'au montage : ' + auto2.status);
  assert.ok(CLAUDE.appels.filter((x) => x.model === 'claude-haiku-5-5' && x.outil === 'ecrire_script').length >= 1, 'qualité économique : le petit modèle écrit');
  t = await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  assert.ok(!t.d.journal.some((x) => /lancée/.test(x)), 'une seule vidéo du pilote par jour');
  t = await api('GET', { tick: '1' }, { auth: 'Bearer faux', cookie: null });
  assert.strictEqual(t.code, 401, 'le cron sans le bon secret ne fait rien');
  // l'autre horloge de la tour : le passage du studio voit que la chaîne du Comptoir ne bat plus
  {
    const jourBt = new Date().toISOString().slice(0, 10);
    await db.upsert('hq_config', { key: 'comptoir:battement', value: { le: new Date(Date.now() - 10 * 60000).toISOString(), services: {} }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
    assert.ok(!(await db.one('hq_config', { eq: { key: 'comptoir:battement' } })).value.silence_dit, 'le Comptoir a battu il y a dix minutes : le studio ne dit rien');
    await db.upsert('hq_config', { key: 'comptoir:battement', value: { le: new Date(Date.now() - 40 * 60000).toISOString(), services: {} }, updated_at: new Date().toISOString() }, { onConflict: 'key' });
    t = await api('GET', { tick: '1' }, { auth: 'Bearer faux', cookie: null });
    assert.ok(!(await db.one('hq_config', { eq: { key: 'comptoir:battement' } })).value.silence_dit, 'un passage refusé ne surveille rien');
    t = await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
    assert.strictEqual(t.code, 200, 'le passage du studio continue');
    assert.strictEqual((await db.one('hq_config', { eq: { key: 'comptoir:battement' } })).value.silence_dit, jourBt, 'le Comptoir n\'a pas battu depuis 40 minutes : le passage du studio le note (et prévient l\'exploitant si la boîte est branchée)');
    await db.remove('hq_config', { eq: { key: 'comptoir:battement' } });
  }

  // 18. le ménage : les fichiers de plus de 30 jours partent, la vidéo reste
  const vieille = (await db.insert('hq_crea_videos', { createur_id: lea.id, status: 'publiee', langues: ['fr'], langue_source: 'fr', rendus: { fr: { etat: 'fini', fichiers: ['video.mp4'] } }, created_at: new Date(Date.now() - 40 * 86400000).toISOString() }))[0];
  await db.remove('hq_config', { eq: { key: 'crea:menage' } });
  const n = await CH.menage(db);
  assert.strictEqual(n, 1);
  assert.strictEqual((await db.one('hq_crea_videos', { eq: { id: vieille.id } })).rendus.fr.etat, 'efface');
  assert.ok(STOCK.effaces.indexOf('crea/' + lea.id + '/' + vieille.id + '/fr/vignette.jpg') >= 0);

  // 19. le script trop court est refusé ; la version d'une langue doit avoir toutes ses phrases
  assert.throws(() => E.nettoyerScript({ beats: [{ voix: 'Une seule phrase.' }] }, false, 'court'), /script inutilisable/);
  assert.strictEqual(E.nettoyerScript(scriptFaux(9, true, 1), true, 'court').beats[0].visuel.requete, 'blue sky clouds');

  // 20. le montage : les sous-titres mot à mot (police, couleur, mot qui s'allume), les fenêtres de chaque phrase
  const temps = { duree: 6.2, segments: [{ debut: 0.25, fin: 2.4, mots: [{ m: 'Le', t0: 0.25, t1: 0.4 }, { m: 'ciel', t0: 0.4, t1: 0.8, fort: true }, { m: 'n\'est', t0: 0.8, t1: 1.1 }, { m: 'pas', t0: 1.1, t1: 1.5 }, { m: 'bleu.', t0: 1.5, t1: 2.4 }] }, { debut: 2.7, fin: 5.3, mots: [{ m: 'Extraordinairement', t0: 2.7, t1: 3.9 }, { m: 'vrai.', t0: 3.9, t1: 5.3 }] }] };
  const ass = M.sousTitres({ texte: { accroche: 'Le ciel *ment*', beats: [{ voix: 'a', ecran: 'Un' }, { voix: 'b', ecran: 'Deux' }] }, plan: { style: 'clips', couleur: '#FF5A8A' } }, temps);
  assert.ok(ass.includes('Style: Sous,Poppins ExtraBold'), 'la police des sous-titres');
  assert.ok(ass.includes('&H008A5AFF'), 'la couleur de la créatrice en ASS (BBGGRR)');
  assert.ok(/Accroche,,0,0,0,,\{[^}]*\}Le ciel ment/.test(ass), 'l\'accroche sans étoiles');
  assert.strictEqual((ass.match(/,Sous,/g) || []).length, 7, 'un événement par mot dit');
  assert.ok(/\\fs\d+\}/.test(ass), 'un mot trop large pour l\'écran : la taille baisse');
  const fen = M.fenetres(temps);
  assert.strictEqual(fen[0].debut, 0); assert.ok(Math.abs(fen[fen.length - 1].fin - 6.2) < 1e-9, 'les fenêtres couvrent toute la vidéo');
  assert.ok(M.HOTES.test('videos.pexels.com') && !M.HOTES.test('evil.com'), 'l\'usine ne télécharge que dans les banques libres');

  // 21. les langues : 28 langues, deux moteurs de voix ; le chinois et le japonais coupent leurs sous-titres par mots
  assert.ok(Object.keys(C.LANGUES).length >= 25, 'plus de vingt-cinq langues');
  const vDe = C.voixDe(C.reglagesDe({}), 'de');
  assert.strictEqual(vDe.moteur, 'piper'); assert.ok(/^de_DE-[a-z0-9_]+-(x_low|low|medium|high)$/.test(vDe.piper), 'une voix Piper allemande');
  assert.strictEqual(C.voixDe(C.reglagesDe({}), 'fr').moteur, 'kokoro');
  assert.strictEqual(C.voixDe(C.reglagesDe({ reglages: { voix: { fr: 'piper:fr_FR-tom-medium' } } }), 'fr').piper, 'fr_FR-tom-medium', 'une voix Piper pour le français aussi');
  assert.strictEqual(C.voixDe(C.reglagesDe({ reglages: { voix: { fr: 'piper:../../etc' } } }), 'fr').voix, 'ff_siwis', 'une voix inconnue est refusée');
  Object.keys(C.LANGUES).forEach((l) => C.LANGUES[l].voix.forEach((v) => { if (/^piper:/.test(v[0])) assert.ok(/^piper:[a-z]{2,3}_[A-Z]{2}-[a-z0-9_]+-(x_low|low|medium|high)$/.test(v[0]), 'nom de voix Piper : ' + v[0]); }));
  assert.ok(C.voixDe(C.reglagesDe({}), 'zh').cjk && C.voixDe(C.reglagesDe({}), 'ja').cjk, 'chinois et japonais : sans espaces');
  const tz = { duree: 3, segments: [{ debut: 0.2, fin: 2.6, mots: [{ m: '你', t0: 0.2, t1: 0.4, o: 0 }, { m: '知道吗？', t0: 0.4, t1: 1.0, o: 1 }, { m: '天空', t0: 1.1, t1: 1.5, o: 5, fort: true }, { m: '其实', t0: 1.5, t1: 1.9, o: 7 }, { m: '不是', t0: 1.9, t1: 2.2, o: 9 }, { m: '蓝色的。', t0: 2.2, t1: 2.6, o: 11 }] }] };
  const assZ = M.sousTitres({ langue: 'zh', voix: { cjk: true }, texte: { accroche: '天空其实不是蓝色的', beats: [{ voix: 'x', ecran: '天空' }] }, plan: { style: 'clips', couleur: '#8B5CF6' } }, tz);
  assert.ok(assZ.includes('Style: Sous,Noto Sans CJK SC'), 'la police chinoise');
  assert.ok(!/Dialogue: 0,[^\n]*,Sous,,0,0,0,,[^\n]*你 知/.test(assZ), 'pas d\'espace entre les mots chinois');
  assert.strictEqual(M.policeDe('ru'), 'Noto Sans ExtraBold'); assert.strictEqual(M.policeDe('ar'), 'Noto Sans Arabic ExtBd'); assert.strictEqual(M.policeDe('de'), 'Poppins ExtraBold');
  assert.deepStrictEqual(M.couper('知道吗？章鱼有三颗心脏。', 6, true).map((x) => Array.from(x).length).slice(0, 1), [6], 'le chinois se coupe tous les n caractères');
  assert.ok(!/^[。！？，]/.test(M.couper('一二三四五六。七八', 6, true)[1] || ''), 'jamais une ligne qui commence par une ponctuation');

  // 22. les modèles de vidéo et l'apparence : le modèle va jusqu'à la plume, le thème accepte jour, nuit, auto
  const avantM = CLAUDE.appels.length;
  const rm = await api('POST', { op: 'creer', sujet: 'Les 3 animaux qui ne dorment presque jamais', modele: 'top3', langues: ['fr'] });
  assert.strictEqual(rm.code, 200, 'une vidéo avec un modèle : ' + JSON.stringify(rm.d));
  assert.strictEqual((await db.one('hq_crea_videos', { eq: { id: rm.d.video.id } })).plan.modele, 'top3');
  await api('POST', { op: 'avancer', id: rm.d.video.id });
  const appelM = CLAUDE.appels.slice(avantM).find((x) => x.outil === 'ecrire_script');
  assert.ok(appelM && /Top 3/.test(appelM.prompt), 'la plume reçoit le modèle');
  const rx = await api('POST', { op: 'creer', sujet: 'Un sujet', modele: 'inexistant', langues: ['fr'] });
  if (rx.code === 200) assert.ok(!(await db.one('hq_crea_videos', { eq: { id: rx.d.video.id } })).plan.modele, 'un modèle inconnu est ignoré');
  const rt = await api('POST', { op: 'reglages', reglages: { theme: { mode: 'sombre', ville: false }, visite_faite: true } });
  assert.strictEqual(rt.d.moi.reglages.theme.mode, 'nuit', 'l\'ancien « sombre » devient la nuit'); assert.strictEqual(rt.d.moi.reglages.theme.ville, false); assert.strictEqual(rt.d.moi.reglages.visite_faite, true);
  const cat = (await api('GET', { op: 'etat' })).d.catalogue;
  assert.ok(cat.modeles.top3 && cat.modeles.top3.nom === 'Top 3' && !cat.modeles.top3.structure, 'le catalogue montre les modèles, pas leurs consignes');
  assert.ok(Array.isArray(cat.naturelles) && cat.naturelles.indexOf('fr') >= 0);

  // 23. la page et la ville se lisent (pas d'erreur de syntaxe dans les fichiers du navigateur)
  const { execFileSync } = require('child_process');
  const fs = require('fs'), os = require('os'), path = require('path');
  execFileSync(process.execPath, ['--check', path.join(__dirname, '../assets/studio/app.js')]);
  const tmp = path.join(os.tmpdir(), 'ville-' + process.pid + '.mjs');
  fs.copyFileSync(path.join(__dirname, '../assets/studio/ville.js'), tmp);
  try { execFileSync(process.execPath, ['--check', tmp]); } finally { fs.unlinkSync(tmp); }

  // 24. les images IA : Mila branche sa clé fal, choisit le look anime avec l'accroche en vidéo ; la plume écrit les
  //     scènes ; Lou fait créer les images en plusieurs tours (une image ratée chez fal est refaite, une image écartée
  //     deux fois par le filtre laisse sa place à Pexels), anime la première scène, puis lance le montage ; le budget
  //     compte tout ; « Refaire le montage » reprend les images ; une clé refusée, plus de crédit, continuer sans IA
  COOKIE = null;
  const mila = await ADM.agir(db, 'crea_creer', { prenom: 'Mila' });
  r = await api('POST', { op: 'invitation', code: mila.code, mdp: 'le studio de mila 2026' });
  assert.strictEqual(r.code, 200);
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-api03-la-cle-de-mila-0123456789abc' });
  assert.strictEqual(r.code, 200);
  r = await api('POST', { op: 'reglages', reglages: { style: 'ia', ia: { style: 'anime', mouvement: 'accroche' }, budget_jour: 5, langues: ['fr', 'en'] } });
  assert.strictEqual(r.d.moi.reglages.style, 'ia'); assert.deepStrictEqual(r.d.moi.reglages.ia, { style: 'anime', mouvement: 'accroche', modele: 'rapide', images: 'turbo' });
  assert.ok(r.d.moi.depense.estime_ia > 0.2 && r.d.moi.depense.estime_video > r.d.moi.depense.estime_ia, 'le coût estimé compte les images IA : ' + JSON.stringify(r.d.moi.depense));
  r = await api('POST', { op: 'reglages', reglages: { ia: { style: 'inconnu', mouvement: 'tout' } } });
  assert.deepStrictEqual(r.d.moi.reglages.ia, { style: 'anime', mouvement: 'tout', modele: 'rapide', images: 'turbo' }, 'un look inconnu est ignoré');
  await api('POST', { op: 'reglages', reglages: { ia: { mouvement: 'accroche' } } });
  const catIa = (await api('GET', { op: 'etat' })).d.catalogue.ia;
  assert.ok(catIa.looks.anime && catIa.looks.anime.nom === 'Anime' && !catIa.looks.anime.prompt, 'le catalogue montre les looks, pas ce que reçoit l\'IA');
  assert.ok(catIa.couts.court.zoom < catIa.couts.court.accroche && catIa.couts.court.accroche < catIa.couts.court.tout && catIa.couts.long.tout > catIa.couts.court.tout, 'les coûts suivent le mouvement et la durée');
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi les flamants roses sont roses', style: 'ia' });
  assert.strictEqual(r.code, 400); assert.ok(/clé fal/.test(r.d.erreur), 'sans clé fal, pas de vidéo en images IA');
  r = await api('POST', { op: 'cle_fal', cle: 'sk-ant-api03-pas-la-bonne-cle-0123456789' });
  assert.strictEqual(r.code, 400); assert.ok(/clé Claude/.test(r.d.erreur), 'une clé Claude collée au mauvais endroit');
  r = await api('POST', { op: 'cle_fal', cle: 'mauvaise-cle-fal-0123:abcdef0123456789abcdef' });
  assert.strictEqual(r.code, 400); assert.ok(/reconnaît pas/.test(r.d.erreur));
  const CLE_FAL = '7c1f2a90-4be3-4f60-9d1e-1a2b3c4d5e6f:0f9e8d7c6b5a49382716abcdef012345';
  r = await api('POST', { op: 'cle_fal', cle: 'Key ' + CLE_FAL });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.moi.connexions.fal.branchee, true); assert.strictEqual(r.d.moi.connexions.fal.fin, '2345');
  let milaDb = await db.one('hq_createurs', { eq: { id: mila.id } });
  assert.ok(!JSON.stringify(milaDb.secrets).includes('0f9e8d7c6b5a'), 'la clé fal est chiffrée en base');

  // la plume écrit les scènes pour l'IA, dans le look choisi ; Mila retouche une scène
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi les flamants roses sont roses', langues: ['fr', 'en'] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); const vIa = r.d.video.id;
  assert.strictEqual(r.d.video.plan.style, 'ia'); assert.deepStrictEqual(r.d.video.plan.ia, { style: 'anime', mouvement: 'accroche', modele: 'rapide', images: 'turbo' });
  v = await jusqua(vIa, 'relecture');
  assert.strictEqual(v.status, 'relecture');
  const ecritIa = CLAUDE.appels.filter((x) => x.outil === 'ecrire_script').pop();
  assert.ok(/style « images IA »/.test(ecritIa.system) && /Anime/.test(ecritIa.system), 'la plume connaît le look et les règles des images IA');
  assert.ok(ecritIa.max_tokens > 3500, 'plus de place pour écrire les scènes');
  assert.ok(v.script.beats[0].visuel.prompt.indexOf('scene 1') > 0 && v.script.beats[0].visuel.mouvement && v.script.beats[0].visuel.requete === 'flamingo lake', 'une scène, un mouvement et une recherche de secours par phrase');
  assert.ok(v.script.direction && !/"/.test(v.script.direction), 'l\'univers commun, sans guillemets doubles');
  const beatsIa = v.script.beats.map((x, i) => (i === 2 ? Object.assign({}, x, { visuel: Object.assign({}, x.visuel, { prompt: 'A fluffy flamingo chick in scene 3, eating tiny pink shrimps, macro shot' }) }) : x));
  r = await api('POST', { op: 'modifier', id: vIa, script: { beats: beatsIa } });
  assert.strictEqual(r.code, 200); assert.ok(/tiny pink shrimps/.test(r.d.video.script.beats[2].visuel.prompt) && r.d.video.script.beats[2].visuel.requete === 'flamingo lake', 'sa retouche garde la recherche de secours');
  r = await api('POST', { op: 'valider', id: vIa });
  assert.strictEqual(r.d.video.status, 'langues');

  // Lou fait créer les images en plusieurs tours, anime la première scène, lance le montage
  FALM.erreurs['scene 4,'] = 1; FALM.filtre['scene 6,'] = 2;
  const avantFal = FALM.envois.length;
  const depAvant = Number(((milaDb.couts || {}).jours || {})[C.jourDe(milaDb)] || 0);
  v = await jusqua(vIa, 'realisation', 4);
  assert.strictEqual(v.status, 'realisation');
  v = await jusqua(vIa, 'fabrication', 8);
  assert.strictEqual(v.status, 'fabrication', 'les images IA sont faites, le montage est lancé : ' + JSON.stringify(v.etape));
  const envIa = FALM.envois.slice(avantFal);
  const imgs = envIa.filter((x) => x.modele === 'fal-ai/flux-2/turbo'), anims = envIa.filter((x) => /image-to-video/.test(x.modele));
  assert.strictEqual(imgs.length, 11, '9 images, une refaite après une erreur, une refaite après le filtre');
  assert.strictEqual(anims.length, 1, 'l\'accroche en vidéo : une seule animation');
  assert.ok(FALM.cles.slice(-3).every((k) => k === CLE_FAL), 'fal reçoit SA clé, nettoyée');
  assert.deepStrictEqual(imgs[0].corps.image_size, { width: 1088, height: 1920 }); assert.strictEqual(imgs[0].corps.output_format, 'jpeg');
  assert.ok(/anime illustration/.test(imgs[0].corps.prompt) && /flamingo chick with big curious eyes/.test(imgs[0].corps.prompt) && /no text/.test(imgs[0].corps.prompt), 'la scène, l\'univers, le look et les règles');
  assert.strictEqual(new Set(imgs.map((x) => x.corps.seed)).size, 1, 'la même graine pour toutes les images de la vidéo');
  assert.ok(imgs.some((x) => /tiny pink shrimps/.test(x.corps.prompt)), 'sa retouche part chez fal');
  assert.strictEqual(JSON.parse(imgs[0].cycle).expiration_duration_seconds, 14 * 86400, 'fal garde les fichiers 14 jours');
  assert.strictEqual(anims[0].corps.image_url, 'https://v3.fal.media/files/i/' + imgs[0].id + '.jpg', 'la vidéo part de la première image');
  assert.strictEqual(anims[0].corps.duration, 2.7); assert.strictEqual(anims[0].corps.resolution, '768P'); assert.strictEqual(anims[0].corps.prompt_expansion_mode, 'balanced');
  assert.ok(/slow push-in/.test(anims[0].corps.prompt), 'le mouvement écrit par la plume');
  const cl = v.plan.clips;
  assert.strictEqual(cl.length, 9);
  assert.strictEqual(cl[0].type, 'video'); assert.ok(/^https:\/\/v3b\.fal\.media\//.test(cl[0].url));
  assert.ok(cl.filter((x, i) => i !== 0 && i !== 5).every((x) => x.type === 'image' && /^https:\/\/v3\.fal\.media\//.test(x.url) && x.h === 1920), 'les autres phrases : leur image IA');
  assert.strictEqual(cl[5].type, 'clip'); assert.ok(/^https:\/\/videos\.pexels\.com\//.test(cl[5].url), 'l\'image écartée deux fois : une vidéo d\'illustration à la place');
  assert.ok(v.plan.credits.length >= 1 && /image IA n'a pas pu être faite/.test(v.etape.note || ''), 'la note le dit : ' + v.etape.note);
  assert.ok(!JSON.stringify(v.plan.generation).includes('queue.fal.run'), 'la page ne voit pas les adresses de suivi');
  const coutIaAttendu = 10 * 0.016 + 0.136;
  assert.ok(Math.abs(v.plan.generation.cout - coutIaAttendu) < 1e-6, 'le coût des images IA (onze envoyées, une rendue après son erreur, l\'animation de 2,7 s) : ' + v.plan.generation.cout);
  milaDb = await db.one('hq_createurs', { eq: { id: mila.id } });
  assert.ok(Number(milaDb.couts.jours[C.jourDe(milaDb)]) - depAvant >= coutIaAttendu - 1e-6, 'le budget du jour compte fal');
  assert.ok(v.cout_usd >= coutIaAttendu, 'le coût de la vidéo compte fal');
  u = await appelUsine('GET', { op: 'montage', video: String(vIa), langue: 'en' });
  assert.strictEqual(u.code, 200); assert.deepStrictEqual(u.d.plan.clips.map((x) => x.type), ['video', 'image', 'image', 'image', 'image', 'clip', 'image', 'image', 'image'], 'l\'usine sait ce qu\'est chaque image');

  // « Refaire le montage » : les images et la vidéo sont reprises, seule l'image écartée est retentée
  await db.update('hq_crea_videos', { status: 'prete', rendus: { fr: { etat: 'fini', fichiers: ['video.mp4'] }, en: { etat: 'fini', fichiers: ['video.mp4'] } }, etape: {} }, { eq: { id: vIa } });
  r = await api('POST', { op: 'refaire', id: vIa });
  assert.strictEqual(r.d.video.status, 'realisation');
  const avantRefaire = FALM.envois.length;
  v = await jusqua(vIa, 'fabrication', 5);
  assert.strictEqual(v.status, 'fabrication');
  assert.strictEqual(FALM.envois.length - avantRefaire, 1, 'refaire : une seule image refaite, le reste est repris');
  assert.strictEqual(v.plan.clips[5].type, 'image', 'cette fois, l\'image IA est là'); assert.strictEqual(v.plan.clips[0].type, 'video');

  // une clé refusée met la vidéo en attente ; une nouvelle clé la relance ; plus de crédit : en attente aussi
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi les chats ronronnent', langues: ['fr'] });
  const vIa2 = r.d.video.id;
  await jusqua(vIa2, 'relecture');
  r = await api('POST', { op: 'valider', id: vIa2 });
  assert.strictEqual(r.d.video.status, 'realisation');
  FALM.refuse = true;
  v = (await api('POST', { op: 'avancer', id: vIa2 })).d.video;
  assert.strictEqual(v.etape.bloque, 'fal'); assert.ok(/fal refuse ta clé/.test(v.etape.erreur), v.etape.erreur);
  assert.strictEqual((await api('GET', { op: 'moi' })).d.moi.connexions.fal.etat, 'refusee', 'Réglages le montre sur sa clé');
  FALM.refuse = false;
  await dormir(5);
  await api('POST', { op: 'cle_fal', cle: CLE_FAL });
  FALM.credit = true;
  v = (await api('POST', { op: 'avancer', id: vIa2 })).d.video;
  assert.strictEqual(v.etape.bloque, 'credit_fal', 'nouvelle clé : Lou reprend, mais le compte fal est vide'); assert.ok(/plus de crédit/.test(v.etape.erreur));
  assert.strictEqual((await api('GET', { op: 'moi' })).d.moi.connexions.fal.etat, 'credit');
  FALM.credit = false;
  r = await api('POST', { op: 'sans_ia', id: vIa2 });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.video.plan.style, 'clips');
  v = await jusqua(vIa2, 'fabrication', 3);
  assert.strictEqual(v.status, 'fabrication', 'continuer sans images IA : des vidéos d\'illustration');
  assert.ok(v.plan.clips.every((x) => !x || !x.type || x.type === 'clip') && /^https:\/\/videos\.pexels\.com\//.test(v.plan.clips[0].url));
  r = await api('POST', { op: 'sans_ia', id: vIa2 });
  assert.strictEqual(r.code, 400, 'plus rien à changer');

  // le budget du jour trop bas : Lou attend avant d'envoyer quoi que ce soit chez fal
  await api('POST', { op: 'reglages', reglages: { budget_jour: 0.05 } });
  const scriptIa = (await db.one('hq_crea_videos', { eq: { id: vIa } })).script;
  const [vb] = await db.insert('hq_crea_videos', { createur_id: mila.id, status: 'realisation', sujet: 'Le budget', titre: 'Le budget', langue_source: 'fr', langues: ['fr'], script: scriptIa, plan: { style: 'ia', ia: { style: 'aquarelle', mouvement: 'zoom' } }, etape: { quoi: 'images', depuis: new Date().toISOString() }, rendus: {}, traductions: {}, publication: {}, critique: {}, idee: {} });
  const avantBudget = FALM.envois.length;
  v = (await api('POST', { op: 'avancer', id: vb.id })).d.video;
  assert.strictEqual(v.etape.bloque, 'budget'); assert.strictEqual(FALM.envois.length, avantBudget, 'rien n\'est parti chez fal');
  assert.deepStrictEqual(FALM.ailleurs, [], 'la clé fal n\'est jamais partie ailleurs que chez fal');

  // ce que fal répond, lu avec prudence : un résultat rangé autrement, une adresse d'ailleurs, les erreurs traduites
  assert.strictEqual(FAL.lireImage({ response: { images: [{ url: 'https://v3.fal.media/x.jpg' }] } }).url, 'https://v3.fal.media/x.jpg', 'un résultat rangé dans « response » se lit aussi');
  assert.ok(FAL.lireImage({ images: [{ url: 'https://ailleurs.example/x.jpg' }] }).erreur && FAL.lireVideo({ video: { url: 'http://v3.fal.media/x.mp4' } }).erreur, 'un fichier ailleurs que chez fal est refusé');
  assert.strictEqual(FAL.traduire(403, { detail: 'User is locked. Reason: Exhausted balance.' }).code, 'fal_credit');
  assert.strictEqual(FAL.traduire(401, {}).code, 'fal_refusee'); assert.strictEqual(FAL.traduire(503, {}).code, 'fal_surcharge');
  assert.strictEqual(FAL.traduire(422, { detail: [{ msg: 'prompt too long' }] }).definitif, true, 'une demande refusée pour de bon ne se réessaie pas telle quelle');
  assert.ok(/prompt too long/.test(FAL.traduire(422, { detail: [{ msg: 'prompt too long' }] }).message));

  // l'usine : les adresses de fal sont acceptées (et seulement elles) ; l'image IA bouge, la vidéo IA garde sa dernière image
  assert.ok(['https://v3.fal.media/files/i/x.jpg', 'https://fal.media/files/x.mp4', 'https://storage.googleapis.com/falserverless/x.png', 'https://videos.pexels.com/v.mp4'].every((x) => M.adresseAutorisee(new URL(x))), 'fal et les banques');
  assert.ok(['https://evil-fal.media/x.jpg', 'https://fal.media.evil.com/x.jpg', 'https://storage.googleapis.com/autre/x.png', 'http://v3.fal.media/x.jpg', 'https://cdn.vimeocdn.com/x.mp4'].every((x) => !M.adresseAutorisee(new URL(x))), 'aucune autre adresse');
  assert.ok(M.adresseAutorisee(new URL('https://cdn.vimeocdn.com/x.mp4'), true), 'les serveurs des banques, seulement après une redirection');
  assert.strictEqual(new Set([0, 1, 2, 3].map((i) => JSON.stringify(M.kenBurns(i, 120)))).size, 4, 'quatre mouvements d\'image différents');
  const outil = (n) => { try { execFileSync(n, ['-version'], { stdio: 'ignore' }); return true; } catch (e) { return false; } };
  if (outil('ffmpeg') && outil('ffprobe')) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ia-'));
    try {
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1088x1920:d=1', '-frames:v', '1', path.join(dir, 'image.jpg')]);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=768x1366:d=2:r=24', '-pix_fmt', 'yuv420p', path.join(dir, 'ia.mp4')]);
      const sonde = (f) => execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height,nb_frames', '-of', 'csv=p=0', f]).toString().trim();
      const a = await M.morceau(dir, 0, { duree: 3.2 }, { fichier: path.join(dir, 'image.jpg'), type: 'image' }, ['111111', '222222']);
      assert.strictEqual(sonde(a), '1080,1920,96', 'l\'image IA devient 3,2 s de vidéo verticale');
      const b2 = await M.morceau(dir, 1, { duree: 3.0 }, { fichier: path.join(dir, 'ia.mp4'), type: 'video' }, ['111111', '222222']);
      assert.strictEqual(sonde(b2), '1080,1920,90', 'la vidéo IA de 2 s tient les 3 s de sa phrase');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }

  // 25. les clés collées depuis un téléphone : la clé seule est gardée (espaces, retour à la ligne, caractères
  //     invisibles, texte autour) ; chaque refus dit exactement pourquoi ; une clé personnelle sans espace de travail
  //     trouve le sien toute seule, et chaque demande le nomme
  const vraie = 'sk-ant-api03-' + 'Ab1_'.repeat(23) + 'xAA';
  assert.strictEqual(CL.lireCle('Ma clé : ' + vraie.slice(0, 40) + '\u200b\n ' + vraie.slice(40) + '.').cle, vraie, 'la clé seule, sans ce qui traînait autour');
  assert.strictEqual(CL.lireCle(vraie.replace(/-/g, '\u2011')).cle, vraie, 'des tirets insécables redeviennent des traits d\'union');
  assert.ok(/version raccourcie/.test(CL.lireCle('sk-ant-api03-R2D...igAA').erreur), 'la clé raccourcie de la liste des clés');
  assert.ok(CL.lireCle('sk-ant-pk01-' + 'Qq7_'.repeat(20)).cle, 'une clé récente sans « api » dedans passe à l\'essai');
  assert.ok(CL.lireCle('ak_' + 'Mm3'.repeat(20)).cle, 'une clé d\'une autre forme aussi : c\'est Claude qui dira');
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-oat01-' + 'x'.repeat(80) });
  assert.strictEqual(r.code, 400); assert.ok(/jeton de connexion/.test(r.d.erreur), 'un jeton de Claude Code n\'est pas une clé : ' + r.d.erreur);
  assert.ok(/20 caractères, commence par « bovq… »/.test(CL.lireCle('bovqi3-fujpu7-hYmzaf').erreur), 'un mot de passe proposé par le téléphone : on dit ce qui a été collé');
  assert.ok(/incomplète/.test(CL.lireCle('sk-ant-api03-abcdef').erreur));
  r = await api('POST', { op: 'cle_claude', cle: 'bovqi3-fujpu7-hYmzaf' });
  assert.strictEqual(r.code, 400); assert.ok(/n'est pas une clé Claude/.test(r.d.erreur));
  const cleSansEspace = 'sk-ant-api03-sans-espace-' + 'Zz9-'.repeat(20) + 'qAA';
  r = await api('POST', { op: 'cle_claude', cle: '  ' + cleSansEspace.slice(0, 50) + '\n' + cleSansEspace.slice(50) + '  ' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.moi.connexions.claude.fin, 'qAA'.padStart(4, '-'));
  milaDb = await db.one('hq_createurs', { eq: { id: mila.id } });
  assert.strictEqual(milaDb.secrets.claude.espace, 'wrkspc_01Default', 'l\'espace par défaut, trouvé tout seul');
  assert.strictEqual(CL.lireCle(SEC.dechiffrer(milaDb.secrets.claude, 'claude:' + mila.id)).cle, cleSansEspace, 'la clé rangée est la clé nettoyée');
  await api('POST', { op: 'reglages', reglages: { budget_jour: 5 } });
  r = await api('POST', { op: 'idees', theme: 'les flamants' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(CLAUDE.espaces[CLAUDE.espaces.length - 1], 'wrkspc_01Default', 'chaque demande nomme l\'espace de la clé');
  // une clé récente sans « api » dedans, qui ne passe qu'en « Authorization: Bearer » : branchée, et toutes les
  // demandes partent en Bearer
  const clePorteur = 'sk-ant-pk01-porteur-' + 'Hh4_'.repeat(22);
  r = await api('POST', { op: 'cle_claude', cle: clePorteur });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  milaDb = await db.one('hq_createurs', { eq: { id: mila.id } });
  assert.strictEqual(milaDb.secrets.claude.porteur, true, 'le studio a vu qu\'elle ne passe qu\'en Bearer');
  r = await api('POST', { op: 'idees', theme: 'les flamants roses' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(CLAUDE.porteurs[CLAUDE.porteurs.length - 1], true, 'et chaque demande part en Bearer');
  assert.strictEqual(CLAUDE.cles[CLAUDE.cles.length - 1], clePorteur);
  const fal2 = await FAL.essayerCle('  Key 7c1f2a90-4be3-4f60-9d1e-1a2b3c4d5e6f:\u200b0f9e8d7c6b5a49382716abcdef012345\n');
  assert.strictEqual(fal2.cle, CLE_FAL, 'la clé fal aussi, nettoyée');

  // 26. la vidéo d'Emma (15 nov.) : la génération 5.5 refuse l'outil imposé (« tool_choice … not supported for this
  //     model »). Le studio le demande en clair, au même tour, sans jamais passer par l'ancien modèle de repli (fermé
  //     aux comptes récents : « model: claude-sonnet-4-5 ») ; les réponses arrivent en flux ; un modèle fermé au compte
  //     est remplacé par le plus proche que sa clé propose ; la cause première reste lisible ; le temps compte
  await api('POST', { op: 'reglages', reglages: { qualite: 'equilibre', budget_jour: 5 } });
  const OUTIL_T = { name: 'proposer_idees', description: 'Des idées', input_schema: { type: 'object', properties: { idees: { type: 'array', items: { type: 'object', properties: { titre: { type: 'string' } } } } }, required: ['idees'] } };
  const demande = (x) => Object.assign({ usage: 'ecrire', system: 'Tu écris des idées.', prompt: 'Des idées sur les flamants.', outil: OUTIL_T, maxTokens: 3500 }, x || {});
  let milaC = await db.one('hq_createurs', { eq: { id: mila.id } });
  CL.oublier();
  const refus0 = CLAUDE.refusOutil || 0, introuv0 = CLAUDE.introuvables || 0, n0 = CLAUDE.appels.length;
  let sortieT = await CL.appeler(db, milaC, demande({ maxTokens: 8000 }));
  assert.strictEqual(sortieT.sortie.idees.length, 5, 'le travail est rendu');
  assert.strictEqual(CLAUDE.refusOutil, refus0 + 1, 'un seul refus, puis l\'outil demandé en clair');
  assert.strictEqual(CLAUDE.introuvables || 0, introuv0, 'jamais l\'ancien modèle de repli');
  assert.strictEqual(sortieT.modele, 'claude-sonnet-5-5');
  assert.strictEqual(CLAUDE.appels.length, n0 + 1, 'un seul appel payé');
  assert.ok(CLAUDE.appels[n0].enClair && CLAUDE.appels[n0].flux, 'demandé en clair, réponse en flux');
  assert.ok(!CLAUDE.appels.some((x) => /4-5/.test(x.model)), 'aucun appel à un modèle 4.5');
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.refusOutil, refus0 + 1, 'retenu : plus de refus pour ce modèle');
  // un tour où le modèle parle sans remplir l'outil : on le lui redemande
  CLAUDE.texteSeul = true;
  let n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 2, 'un tour de texte, puis l\'outil');
  assert.ok(/Appelle maintenant l'outil proposer_idees/.test(texteDe(CLAUDE.corps.messages[2].content)) && sortieT.sortie.idees.length === 5);
  // 26 bis. La réponse coupée ou vide n'est JAMAIS un travail rendu (boutique Moufli, 18 déc. : une stratégie SEO et un
  //     plan Google Ads vides, gardés et payés). Sonnet 5.5 réfléchit d'office et cette réflexion compte dans max_tokens :
  //     le plafond envoyé est la taille de la réponse plus la place de la réflexion.
  assert.strictEqual(CLAUDE.appels[CLAUDE.appels.length - 1].max_tokens, 3500 + CL.MARGE_REFLEXION, 'la place de la réflexion s\'ajoute à celle de la réponse');
  const depenseDe = async () => C.depense(await db.one('hq_createurs', { eq: { id: mila.id } })).jour;
  // (ces essais dépensent exprès : la dépense du jour est remise où elle était à la fin, pour la suite)
  const coutsAvant = (await db.one('hq_createurs', { eq: { id: mila.id } })).couts;
  const IDEES = { idees: [1, 2, 3, 4, 5].map((i) => ({ titre: 'Idée ' + i })) };
  const coupee = (body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_coupe', name: outil, json: '{"idees":[{"titre":"Idée 1"},{"tit' }], stop_reason: 'max_tokens', usage: { input_tokens: 3000, output_tokens: body.max_tokens } });
  // une réponse coupée par la longueur en plein outil : refaite une fois, avec le plafond le plus haut, la même demande
  CLAUDE.suite = [coupee];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 2); assert.strictEqual(CLAUDE.appels[n1 + 1].max_tokens, CL.JETONS_MAX, 'relancée avec le plafond le plus haut');
  assert.strictEqual(CLAUDE.appels[n1 + 1].corps.messages.length, 1, 'sans recherche à garder, la même demande repart telle quelle');
  assert.strictEqual(sortieT.sortie.idees.length, 5);
  const NORMALE = (4000 * 2 + 1500 * 10) / 1e6;   // une réponse ordinaire du faux Claude, au prix de Sonnet 5.5
  assert.ok(Math.abs(sortieT.cout - ((3000 * 2 + 13500 * 10) / 1e6 + NORMALE)) < 1e-9, 'la réponse coupée est payée et comptée : ' + sortieT.cout);
  // coupée deux fois : une erreur, jamais un travail vide ; les deux réponses sont comptées dans la dépense du jour
  CLAUDE.suite = [coupee, coupee];
  n1 = CLAUDE.appels.length;
  let avantJ = await depenseDe();
  const compteur = { total: 0 };
  await assert.rejects(CL.avecDepense(compteur, () => CL.appeler(db, milaC, demande())), (e) => e.code === 'claude' && /coupée par sa longueur/.test(e.message), 'coupée deux fois : une erreur');
  assert.strictEqual(CLAUDE.appels.length, n1 + 2, 'deux réponses au plus, pas une de plus');
  const deuxCoupes = ((3000 * 2 + 13500 * 10) + (3000 * 2 + CL.JETONS_MAX * 10)) / 1e6;
  assert.ok(Math.abs((await depenseDe()) - avantJ - deuxCoupes) < 1e-6, 'les deux réponses coupées restent comptées dans la dépense du jour');
  assert.ok(Math.abs(compteur.total - deuxCoupes) < 1e-6, 'et dans le compteur de la mission, qui les garde malgré l\'échec : ' + compteur.total);
  // un outil dont le JSON ne se relit pas, même sans « max_tokens » : traité comme coupé, jamais pris pour une entrée vide
  CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_x', name: outil, json: '{"idees":[{"titre":"Idée' }], stop_reason: 'tool_use' })];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 2); assert.strictEqual(sortieT.sortie.idees.length, 5, 'un JSON illisible est redemandé');
  // la connexion tombe au milieu de la réponse (ni raison d'arrêt ni fin de message) : une coupure, pas une réponse
  CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_i', name: outil, json: '{"idees":[', ouvert: true }], interrompu: true })];
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.appeler(db, milaC, demande()), (e) => e.code === 'surcharge' && /coupée en route/.test(e.message), 'un flux interrompu est une coupure');
  assert.strictEqual(CLAUDE.appels.length, n1 + 1);
  // l'outil appelé avec une entrée vide : redemandé une fois, dans la conversation (sa réponse d'outil, en erreur)
  CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'thinking', signature: 'sig-1' }, { type: 'tool_use', id: 'tu_vide', name: outil, input: {} }] })];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 2); assert.strictEqual(sortieT.sortie.idees.length, 5, 'un travail vide est redemandé');
  let suiteM = CLAUDE.appels[n1 + 1].corps.messages;
  assert.strictEqual(suiteM.length, 3);
  assert.deepStrictEqual(suiteM[1].content.map((x) => x.type), ['thinking', 'tool_use'], 'la réponse repart entière, sa réflexion comprise');
  assert.strictEqual(suiteM[1].content[0].signature, 'sig-1', 'la réflexion repart avec sa signature, telle quelle');
  let retour = suiteM[2].content.find((x) => x.type === 'tool_result');
  assert.ok(retour && retour.tool_use_id === 'tu_vide' && retour.is_error === true && /il manque idees/.test(retour.content), 'l\'outil vide reçoit sa réponse, en erreur : ' + JSON.stringify(suiteM[2].content));
  // vide deux fois : une erreur
  const vide = (body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_v' + CLAUDE.appels.length, name: outil, input: {} }] });
  CLAUDE.suite = [vide, vide];
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.appeler(db, milaC, demande()), (e) => e.code === 'claude' && /travail vide \(idees absents\)/.test(e.message), 'vide deux fois : une erreur');
  assert.strictEqual(CLAUDE.appels.length, n1 + 2);
  // le travail emballé dans une clé de plus (objet, ou texte JSON) : déballé, sans nouvelle demande
  for (const emballe of [{ resultat: IDEES }, { reponse: JSON.stringify(IDEES) }]) {
    CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_e', name: outil, input: emballe }] })];
    n1 = CLAUDE.appels.length;
    sortieT = await CL.appeler(db, milaC, demande());
    assert.strictEqual(CLAUDE.appels.length, n1 + 1); assert.strictEqual(sortieT.sortie.idees.length, 5, 'déballé : ' + JSON.stringify(Object.keys(emballe)));
  }
  // un outil à plusieurs champs obligatoires : plus de la moitié absents, il est redemandé ; une liste vide ou un zéro
  // sont des réponses (« aucun »), pas des absences
  const OUTIL_P = { name: 'plan', description: 'Un plan', input_schema: { type: 'object', required: ['resume', 'groupes', 'budget'], properties: { resume: { type: 'string' }, groupes: { type: 'array', items: { type: 'string' } }, budget: { type: 'number' } } } };
  CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_p1', name: outil, input: { resume: 'Un plan.' } }] }), (body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_p2', name: outil, input: { resume: 'Un plan.', groupes: [], budget: 0 } }] })];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande({ outil: OUTIL_P }));
  assert.strictEqual(CLAUDE.appels.length, n1 + 2, 'deux champs obligatoires sur trois absents : redemandé');
  assert.deepStrictEqual(sortieT.sortie, { resume: 'Un plan.', groupes: [], budget: 0 }, 'une liste vide et un zéro sont des réponses');
  CLAUDE.suite = [(body, outil) => ({ content: [{ type: 'tool_use', id: 'tu_p3', name: outil, input: { resume: 'Un plan.', groupes: ['a'] } }] })];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande({ outil: OUTIL_P }));
  assert.strictEqual(CLAUDE.appels.length, n1 + 1, 'un champ sur trois absent : gardé tel quel');
  // coupée après des recherches déjà payées : les recherches et leurs résultats repartent tels qu'ils sont arrivés, la
  // réflexion signée aussi ; l'outil à moitié écrit, la recherche sans résultat et la réflexion sans signature tombent
  const RESULTAT = { type: 'web_search_tool_result', tool_use_id: 'srv_1', content: [{ type: 'web_search_result', url: 'https://exemple.fr/flamants', title: 'Les flamants', encrypted_content: 'CHIFFRE-1', page_age: '3 jours' }] };
  CLAUDE.suite = [(body, outil) => ({ content: [
    { type: 'thinking', signature: 'sig-a' }, { type: 'server_tool_use', id: 'srv_1', name: 'web_search', input: { query: 'flamants roses' } }, RESULTAT,
    { type: 'text', text: 'Je prépare les idées.' }, { type: 'server_tool_use', id: 'srv_2', name: 'web_search', input: { query: 'sans réponse' } }, { type: 'thinking', signature: 'sig-b' }, { type: 'thinking' },
    { type: 'tool_use', id: 'tu_c', name: outil, json: '{"idees":[{"titre":"Id' }], stop_reason: 'max_tokens', usage: { input_tokens: 40000, output_tokens: body.max_tokens, server_tool_use: { web_search_requests: 2 } } })];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande({ recherches: 2 }));
  assert.strictEqual(CLAUDE.appels.length, n1 + 2); assert.strictEqual(sortieT.sortie.idees.length, 5);
  suiteM = CLAUDE.appels[n1 + 1].corps.messages;
  assert.strictEqual(suiteM.length, 3, 'la demande, ce qui est entier de la réponse, la consigne');
  assert.deepStrictEqual(suiteM[1].content.map((x) => x.type + (x.id ? ':' + x.id : '')), ['thinking', 'server_tool_use:srv_1', 'web_search_tool_result', 'text'], 'gardé : ' + JSON.stringify(suiteM[1].content.map((x) => x.type)));
  assert.deepStrictEqual(suiteM[1].content[2], RESULTAT, 'le résultat de recherche repart exactement comme il est arrivé (son contenu chiffré compris)');
  assert.deepStrictEqual(suiteM[1].content[1].input, { query: 'flamants roses' });
  assert.ok(/coupée par sa longueur/.test(texteDe(suiteM[2].content)) && /aucune nouvelle recherche/.test(texteDe(suiteM[2].content)), 'la consigne : l\'outil seul, sans nouvelle recherche');
  assert.strictEqual(CLAUDE.appels[n1 + 1].corps.tools.length, 2, 'les mêmes outils que la demande qui a fait les recherches');
  assert.strictEqual(CLAUDE.appels[n1 + 1].max_tokens, CL.JETONS_MAX);
  assert.ok(Math.abs(sortieT.cout - ((40000 * 2 + 13500 * 10) / 1e6 + 2 * 0.01 + NORMALE)) < 1e-9, 'les recherches sont payées une seule fois : ' + sortieT.cout);
  // Claude refuse la suite qu'on lui renvoie (un bloc qu'il n'accepte pas) : la demande d'origine repart seule, avec la
  // place agrandie ; ce refus ne coûte rien, et la mission n'échoue pas pour autant
  const coupeeApresRecherche = (body, outil) => ({ content: [{ type: 'server_tool_use', id: 'srv_9', name: 'web_search', input: { query: 'flamants' } }, Object.assign({}, RESULTAT, { tool_use_id: 'srv_9' }), { type: 'tool_use', id: 'tu_c9', name: outil, json: '{"idees":[' }], stop_reason: 'max_tokens', usage: { input_tokens: 40000, output_tokens: body.max_tokens, server_tool_use: { web_search_requests: 1 } } });
  CLAUDE.suite = [coupeeApresRecherche, { refus: 400, message: 'messages.1.content.0: unexpected block in assistant turn' }];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande({ recherches: 2 }));
  assert.deepStrictEqual(CLAUDE.appels.slice(n1).map((x) => [x.corps.messages.length, x.max_tokens]), [[1, 13500], [3, CL.JETONS_MAX], [1, CL.JETONS_MAX]], 'la suite refusée : la demande d\'origine repart seule, au plafond agrandi');
  assert.strictEqual(sortieT.sortie.idees.length, 5);
  assert.ok(Math.abs(sortieT.cout - ((40000 * 2 + 13500 * 10) / 1e6 + 0.01 + NORMALE)) < 1e-9, 'le refus ne coûte rien : ' + sortieT.cout);
  // la même chose après un outil rendu vide dont la suite est refusée
  CLAUDE.suite = [vide, { refus: 400, message: 'messages.2.content.0.tool_result: unexpected' }];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.deepStrictEqual(CLAUDE.appels.slice(n1).map((x) => x.corps.messages.length), [1, 3, 1]); assert.strictEqual(sortieT.sortie.idees.length, 5);
  // un plafond de sortie que le modèle refuse (un modèle plus petit) : repris à sa mesure, le refus ne coûte rien ; et
  // coupé à ce plafond-là, il n'y a pas plus de place à donner : une erreur
  CLAUDE.suite = [{ refus: 400, message: 'max_tokens: 13500 > 8192, which is the maximum allowed number of output tokens for ce-modele' }];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 2); assert.strictEqual(CLAUDE.appels[n1 + 1].max_tokens, 8192, 'repris au plafond que le modèle annonce');
  assert.strictEqual(sortieT.sortie.idees.length, 5);
  CLAUDE.suite = [{ refus: 400, message: 'max_tokens: 13500 > 8192, which is the maximum allowed number of output tokens for ce-modele' }, coupee];
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.appeler(db, milaC, demande()), (e) => e.code === 'claude' && /coupée par sa longueur \(8192 jetons\)/.test(e.message));
  assert.strictEqual(CLAUDE.appels.length, n1 + 2);
  assert.deepStrictEqual(CLAUDE.suite, [], 'toutes les réponses écrites d\'avance ont servi');
  // le temps qu'il faut devant soi suit la taille de la réponse attendue : une minute ne suffit pas à une longue réponse
  // (rien n'est demandé, rien n'est payé), elle suffit à une courte
  assert.deepStrictEqual([500, 3500, 8000, 20000].map(CL.tempsPour), [32000, 59000, 95000, 95000]);
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.avecEcheance(Date.now() + 60000, () => CL.appeler(db, milaC, demande({ maxTokens: 8000 }))), (e) => e.code === 'temps');
  assert.strictEqual(CLAUDE.appels.length, n1, 'une longue réponse n\'est pas lancée à une minute de la coupure');
  sortieT = await CL.avecEcheance(Date.now() + 60000, () => CL.appeler(db, milaC, demande({ maxTokens: 500 })));
  assert.strictEqual(CLAUDE.appels.length, n1 + 1, 'une courte, si');
  // coupée, et plus le temps de la redemander dans ce passage : un essai compté (pas une simple attente), pour qu'une
  // mission ne repaie pas sa première réponse à chaque passage sans jamais s'arrêter
  CLAUDE.suite = [async (body, outil) => { await dormir(700); return coupee(body, outil); }];
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.avecEcheance(Date.now() + CL.tempsPour(3500) + 300, () => CL.appeler(db, milaC, demande())), (e) => e.code === 'claude' && /le temps manquait/.test(e.message), 'après une réponse payée, le temps qui manque est un essai compté');
  assert.strictEqual(CLAUDE.appels.length, n1 + 1);
  // le budget du jour ne couvre pas la réservation avec la place de la réflexion : la demande part avec la seule place
  // de la réponse (comme avant) plutôt que de ne pas partir ; s'il ne couvre même pas cela, elle ne part pas
  const budgetA = async (reste) => { const cx = await db.one('hq_createurs', { eq: { id: mila.id } }); const j = C.jourDe(cx); await db.update('hq_createurs', { couts: Object.assign({}, cx.couts, { jours: Object.assign({}, (cx.couts || {}).jours, { [j]: 5 - reste }) }) }, { eq: { id: mila.id } }); return db.one('hq_createurs', { eq: { id: mila.id } }); };
  milaC = await budgetA(0.12);
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(CLAUDE.appels.length, n1 + 1); assert.strictEqual(CLAUDE.appels[n1].max_tokens, 3500, 'budget serré : la demande part avec la place de la réponse seule');
  assert.strictEqual(sortieT.sortie.idees.length, 5);
  assert.ok((await depenseDe()) <= 5 + 1e-9, 'le budget du jour n\'est jamais dépassé');
  // coupée avec un budget qui ne couvre pas le plafond le plus haut : la reprise part au double de ce qui a été coupé
  milaC = await budgetA(0.45);
  CLAUDE.suite = [coupee];
  n1 = CLAUDE.appels.length;
  sortieT = await CL.appeler(db, milaC, demande());
  assert.deepStrictEqual(CLAUDE.appels.slice(n1).map((x) => x.max_tokens), [13500, 27000], 'la reprise au double quand le budget ne couvre pas 32 000 jetons');
  milaC = await budgetA(0.02);
  n1 = CLAUDE.appels.length;
  await assert.rejects(CL.appeler(db, milaC, demande()), (e) => e.code === 'budget');
  assert.strictEqual(CLAUDE.appels.length, n1, 'budget épuisé : rien n\'est demandé');
  await db.update('hq_createurs', { couts: coutsAvant }, { eq: { id: mila.id } });
  milaC = await db.one('hq_createurs', { eq: { id: mila.id } });
  // un compte où le modèle moyen n'est pas ouvert : le plus récent de la même famille que sa clé propose, compté au prix prudent
  const cleFermee = 'sk-ant-api03-compte-ferme-' + 'Rr5_'.repeat(20) + 'kAA';
  r = await api('POST', { op: 'cle_claude', cle: cleFermee });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  milaC = await db.one('hq_createurs', { eq: { id: mila.id } });
  sortieT = await CL.appeler(db, milaC, demande());
  assert.strictEqual(sortieT.modele, 'claude-sonnet-5', 'remplacé par le Sonnet le plus récent de sa liste : ' + sortieT.modele);
  assert.ok(Math.abs(sortieT.cout - (4000 * 3 + 1500 * 15) / 1e6) < 1e-9, 'au prix prudent d\'un Sonnet : ' + sortieT.cout);
  assert.strictEqual(CL.modeleNomme('claude-opus-5-5', 'genius').out, 20, 'un modèle prévu garde son prix');
  // un compte où rien ne passe : la cause première d'abord, celle du remplaçant ensuite
  const cleVide = 'sk-ant-api03-compte-vide-' + 'Vv6_'.repeat(20) + 'mAA';
  r = await api('POST', { op: 'cle_claude', cle: cleVide });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  milaC = await db.one('hq_createurs', { eq: { id: mila.id } });
  await assert.rejects(CL.appeler(db, milaC, demande()), (e) => e.code === 'claude' && /refusé la demande : claude-sonnet-5-5 : model: claude-sonnet-5-5 ; claude-sonnet-5 : model: claude-sonnet-5/.test(e.message), 'la cause première reste lisible');
  // le temps : moins de 30 secondes avant la coupure de la fonction, rien n'est demandé ; dans la chaîne, le passage
  // suivant reprend sans compter d'essai
  r = await api('POST', { op: 'cle_claude', cle: vraie });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  milaC = await db.one('hq_createurs', { eq: { id: mila.id } });
  const n3 = CLAUDE.appels.length;
  const bientot = () => Date.now() + 10000;
  await assert.rejects(CL.avecEcheance(bientot(), () => CL.appeler(db, milaC, demande())), (e) => e.code === 'temps');
  assert.strictEqual(CLAUDE.appels.length, n3, 'rien de demandé, rien de payé');
  const vt = await CH.creer(db, milaC, { sujet: 'Les flamants dorment sur une patte', langues: ['fr'], format: 'court', style: 'clips' });
  assert.ok(vt.video, JSON.stringify(vt));
  // deux requêtes en même temps : chacune garde son heure de coupure
  await Promise.all([CL.avecEcheance(bientot(), () => CH.avancer(db, mila.id, vt.video.id)), CL.avecEcheance(Date.now() + 280000, () => dormir(5))]);
  let vtDb = await db.one('hq_crea_videos', { eq: { id: vt.video.id } });
  assert.ok(vtDb.status === 'ecriture' && !vtDb.etape.erreur && !vtDb.etape.essais && vtDb.etape.attendre_jusqu, 'reprise au passage suivant, sans essai compté : ' + JSON.stringify(vtDb.etape));
  await db.update('hq_crea_videos', { etape: Object.assign({}, vtDb.etape, { attendre_jusqu: null }) }, { eq: { id: vt.video.id } });
  await CH.avancer(db, mila.id, vt.video.id);
  vtDb = await db.one('hq_crea_videos', { eq: { id: vt.video.id } });
  assert.ok(vtDb.script && vtDb.script.beats && vtDb.status === 'ecriture' && vtDb.etape.quoi === 'critique', 'puis le script s\'écrit : ' + vtDb.status + ' ' + JSON.stringify(vtDb.etape));

  // 27. les voix naturelles et les images qui collent (16 nov.). Avec sa clé fal, chaque phrase de chaque langue est
  //     dite par une voix d'ElevenLabs (Eleven v4) ; l'usine reçoit un fichier par phrase ; une langue dont une phrase
  //     rate deux fois prend la voix gratuite en entier ; « Refaire le montage » ne repaie rien. Lou choisit parmi
  //     plusieurs vidéos par phrase, crée une image là où aucune ne montre la phrase ; elle écoute une voix avant de
  //     choisir ; une vidéo bloquée par fal continue avec la voix gratuite.
  r = await api('POST', { op: 'reglages', reglages: { voix_ia: { actif: true, voix: 'Brian' }, langues: ['fr', 'en'], budget_jour: 5, style: 'clips' } });
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.d.moi.reglages.voix_ia, { actif: true, voix: 'Brian' });
  assert.ok(r.d.moi.depense.estime_voix > 0 && r.d.moi.depense.estime_video > r.d.moi.depense.estime_voix, 'la voix est comptée dans le coût d\'une vidéo : ' + JSON.stringify(r.d.moi.depense));
  r = await api('POST', { op: 'reglages', reglages: { voix_ia: { voix: 'Personne' } } });
  assert.strictEqual(r.d.moi.reglages.voix_ia.voix, 'Brian', 'une voix inconnue ne passe pas');
  const catV = (await api('GET', { op: 'etat' })).d.catalogue;
  assert.ok(catV.voix_ia && catV.voix_ia.voix.Jessica && catV.voix_ia.couts.court > 0 && catV.voix_ia.couts.long > catV.voix_ia.couts.court, 'la page connaît les voix et leur prix');
  // écouter une voix : une phrase dans sa langue, sur sa clé fal, comptée sur son budget
  const depEcoute = (await db.one('hq_createurs', { eq: { id: mila.id } })).couts.total;
  let nVoix = FALM.voix.length;
  r = await api('POST', { op: 'ecouter_voix', voix: 'Lily', langue: 'fr' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.ok(/^https:\/\/v3\.fal\.media\//.test(r.d.url));
  const ec = FALM.voix[nVoix];
  assert.strictEqual(FALM.voix.length, nVoix + 1); assert.strictEqual(ec.modele, 'elevenlabs/tts/eleven-v4');
  assert.strictEqual(ec.corps.voice, 'Lily'); assert.strictEqual(ec.corps.language_code, 'fr'); assert.ok(/raconterai/.test(ec.corps.text) && ec.cycle, 'la phrase d\'écoute, gardée 14 jours');
  assert.ok((await db.one('hq_createurs', { eq: { id: mila.id } })).couts.total > depEcoute, 'l\'écoute est comptée');
  assert.strictEqual((await api('POST', { op: 'ecouter_voix', voix: 'Personne', langue: 'fr' })).code, 400);
  // une vidéo : Lou trouve la phrase 3 hors sujet (une image est créée), une phrase anglaise rate deux fois
  r = await api('POST', { op: 'creer', sujet: 'Comment se forme le caca', langues: ['fr', 'en'], format: 'court', style: 'clips' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const vVoix = r.d.video.id;
  let vv = await jusqua(vVoix, 'relecture');
  assert.strictEqual(vv.status, 'relecture');
  r = await api('POST', { op: 'valider', id: vVoix });
  CLAUDE.horsSujet = [3];
  FALM.voixRatees['English sentence 4 '] = 2;
  nVoix = FALM.voix.length;
  const nDirectes = FALM.directes.length;
  vv = await jusqua(vVoix, 'fabrication');
  CLAUDE.horsSujet = [];
  assert.strictEqual(vv.status, 'fabrication', 'montage lancé : ' + JSON.stringify(vv.etape));
  const nFr = vv.script.beats.length, nEn = vv.traductions.en.beats.length;
  const dites = FALM.voix.slice(nVoix);
  assert.strictEqual(dites.filter((x) => x.corps.language_code === 'fr').length, nFr, 'chaque phrase française dite une fois');
  assert.ok(dites.every((x) => x.corps.voice === 'Brian' && x.modele === 'elevenlabs/tts/eleven-v4' && !/\*/.test(x.corps.text) && x.corps.seed === dites[0].corps.seed), 'sa voix, sans les étoiles, la même graine');
  assert.strictEqual(dites.filter((x) => /English sentence 4 /.test(x.corps.text)).length, 2, 'la phrase ratée : deux essais');
  assert.deepStrictEqual(vv.plan.voix_ia.langues.fr, { etat: 'fini', faites: nFr, total: nFr }); assert.strictEqual(vv.plan.voix_ia.langues.en.etat, 'echec');
  assert.ok(!JSON.stringify(vv.plan.voix_ia).includes('fal.media'), 'la page ne voit pas les fichiers de voix');
  // les images : la phrase 3 n'avait pas de bonne vidéo, une image a été créée pour elle sur sa clé fal
  assert.strictEqual(FALM.directes.length, nDirectes + 1, 'une image créée');
  assert.ok(/stomach/.test(FALM.directes[nDirectes].corps.prompt) && /no text/.test(FALM.directes[nDirectes].corps.prompt));
  assert.strictEqual(vv.plan.clips[2].type, 'image'); assert.ok(/^https:\/\/v3\.fal\.media\//.test(vv.plan.clips[2].url));
  assert.ok(vv.plan.clips.filter((x, i) => i !== 2).every((x) => x && /^https:\/\/videos\.pexels\.com\//.test(x.url)), 'les autres phrases : une vidéo choisie par Lou');
  assert.ok(/1 image créée/.test(vv.etape.note || ''), vv.etape.note);
  const ch = CLAUDE.choix[CLAUDE.choix.length - 1];
  assert.ok(/PHRASE 3 :/.test(ch.prompt) && /la plume voulait montrer/.test(ch.prompt), 'Lou voit chaque phrase et ce que la plume voulait montrer');
  assert.ok(CLAUDE.appels.filter((x) => x.outil === 'choisir_images').pop().model === 'claude-haiku-5-5', 'le petit modèle choisit les images');
  // l'usine : les fichiers de chaque phrase en français, la voix gratuite en anglais
  let uc = await appelUsine('GET', { op: 'montage', video: String(vVoix), langue: 'fr' });
  assert.strictEqual(uc.code, 200, JSON.stringify(uc.d));
  assert.strictEqual(uc.d.voix.moteur, 'fichiers'); assert.strictEqual(uc.d.voix.fichiers.length, uc.d.texte.beats.length);
  assert.ok(uc.d.voix.fichiers.every((x) => /^https:\/\/v3\.fal\.media\/files\/a\//.test(x)) && uc.d.voix.secours.moteur === 'kokoro', 'la voix naturelle, avec la voix gratuite en secours');
  uc = await appelUsine('GET', { op: 'montage', video: String(vVoix), langue: 'en' });
  assert.strictEqual(uc.d.voix.moteur, 'kokoro', 'la langue ratée : la voix gratuite en entier');
  // « Refaire le montage » : rien n'est redit (même texte, même voix, récent) ; l'anglais retente
  await db.update('hq_crea_videos', { status: 'prete', rendus: { fr: { etat: 'fini', fichiers: ['video.mp4'] }, en: { etat: 'fini', fichiers: ['video.mp4'] } }, etape: {} }, { eq: { id: vVoix } });
  nVoix = FALM.voix.length;
  r = await api('POST', { op: 'refaire', id: vVoix });
  assert.strictEqual(r.d.video.status, 'realisation');
  vv = await jusqua(vVoix, 'fabrication');
  const redites = FALM.voix.slice(nVoix);
  assert.ok(redites.length === 1 && /English sentence 4 /.test(redites[0].corps.text), 'refaire : seule la phrase anglaise ratée est redite, le reste est repris (' + redites.length + ' sur ' + (nFr + nEn) + ')');
  assert.strictEqual(vv.plan.voix_ia.langues.en.etat, 'fini');
  // fal refuse sa clé pendant les voix : la vidéo attend ; elle continue avec la voix gratuite
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi on baille', langues: ['fr'], format: 'court', style: 'clips' });
  const vBloc = r.d.video.id;
  await jusqua(vBloc, 'relecture');
  await api('POST', { op: 'valider', id: vBloc });
  FALM.refuse = true;
  vv = await jusqua(vBloc, ['fabrication', 'realisation'], 3);
  assert.strictEqual(vv.etape.bloque, 'fal', 'clé refusée pendant les voix : en attente ' + JSON.stringify(vv.etape));
  FALM.refuse = false;
  nVoix = FALM.voix.length;
  r = await api('POST', { op: 'sans_ia', id: vBloc });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.plan.style, 'clips');
  vv = await jusqua(vBloc, 'fabrication', 3);
  assert.strictEqual(vv.status, 'fabrication'); assert.strictEqual(FALM.voix.length, nVoix, 'avec la voix gratuite : plus rien chez fal');
  uc = await appelUsine('GET', { op: 'montage', video: String(vBloc), langue: 'fr' });
  assert.strictEqual(uc.d.voix.moteur, 'kokoro');
  assert.strictEqual((await api('POST', { op: 'sans_ia', id: vBloc })).code, 400, 'plus rien à changer');
  await api('POST', { op: 'cle_fal', cle: CLE_FAL });
  // voix naturelles coupées : la voix gratuite, rien chez fal
  r = await api('POST', { op: 'reglages', reglages: { voix_ia: { actif: false } } });
  assert.strictEqual(r.d.moi.reglages.voix_ia.actif, false); assert.strictEqual(r.d.moi.depense.estime_voix, 0);
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi le chat ronronne', langues: ['fr'], format: 'court', style: 'texte' });
  const vSans = r.d.video.id;
  await jusqua(vSans, 'relecture');
  await api('POST', { op: 'valider', id: vSans });
  nVoix = FALM.voix.length;
  vv = await jusqua(vSans, 'fabrication');
  assert.strictEqual(vv.status, 'fabrication'); assert.strictEqual(FALM.voix.length, nVoix, 'voix naturelles coupées : rien chez fal');
  await api('POST', { op: 'reglages', reglages: { voix_ia: { actif: true } } });

  // 28. la messagerie (16 nov.) : Louis et chaque créatrice s'écrivent dans l'appli, en direct ; des fichiers dans les
  //     deux sens, envoyés droit dans le stockage (l'espace « messages ») ; une vidéo prête de son studio ; le compteur
  //     des non lus ; le « vu » ; Louis prévenu une fois par série de messages ; chacune ne voit que sa conversation ;
  //     les fichiers partent après 60 jours
  const MSG = require('../lib/createurs/messages');
  const alertesAvant = (await db.select('hq_messages', { eq: { to_id: 'louis', kind: 'alerte' } })).length;
  r = await api('POST', { op: 'message', texte: 'Coucou Louis ! Tu peux regarder ma dernière vidéo ?' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.message.auteur, 'createur');
  let alertes = await db.select('hq_messages', { eq: { to_id: 'louis', kind: 'alerte' }, order: 'id.desc' });
  assert.strictEqual(alertes.length, alertesAvant + 1, 'Louis prévenu dans la tour'); assert.ok(/Mila t'a écrit/.test(alertes[0].subject) && /dernière vidéo/.test(alertes[0].body));
  r = await api('POST', { op: 'message', texte: 'Et une question sur les hashtags.' });
  assert.strictEqual((await db.select('hq_messages', { eq: { to_id: 'louis', kind: 'alerte' } })).length, alertesAvant + 1, 'pas prévenu deux fois pour la même série');
  const deuxiemeElle = r.d.message.id;
  // Louis : le compteur dans la tour, la conversation, ses messages à elle passent en lus
  let tour = await ADM.agir(db, 'crea_liste', {});
  assert.strictEqual(tour.createurs.find((x) => x.id === mila.id).messages_non_lus, 2, 'le compteur de Louis');
  let conv = await ADM.agir(db, 'crea_messages', { id: mila.id, lire: true });
  assert.strictEqual(conv.prenom, 'Mila'); assert.strictEqual(conv.messages.length, 2); assert.strictEqual(conv.non_lus, 0);
  assert.strictEqual((await ADM.agir(db, 'crea_liste', {})).createurs.find((x) => x.id === mila.id).messages_non_lus, 0);
  let vueElle = await api('GET', { op: 'messages' });
  assert.strictEqual(vueElle.d.vu_jusqua, deuxiemeElle, 'elle voit que Louis a lu');
  // Louis répond avec une vidéo de son téléphone : le lien d'envoi, le fichier qui arrive, le message
  const env = await ADM.agir(db, 'crea_message_envoi', { id: mila.id, nom: 'Mon exemple TikTok.MOV', type: 'video/quicktime', taille: 30 * 1048576 });
  assert.ok(new RegExp('^conv/' + mila.id + '/\\d{6}/[a-f0-9]{12}-mon-exemple-tiktok\\.mov$').test(env.chemin), env.chemin);
  assert.ok(/\/object\/upload\/sign\/messages\/conv\//.test(env.url) && env.type === 'video/quicktime', 'un lien d\'envoi droit vers l\'espace « messages »');
  const piece = { chemin: env.chemin, nom: 'Mon exemple TikTok.MOV', type: 'video/quicktime', taille: 30 * 1048576 };
  await assert.rejects(ADM.agir(db, 'crea_message', { id: mila.id, texte: 'Regarde', pieces: [piece] }), /pas arrivé/, 'un fichier pas arrivé est refusé');
  STOCK.arrives.add(env.chemin);
  const rep = await ADM.agir(db, 'crea_message', { id: mila.id, texte: 'Regarde cet exemple : https://www.tiktok.com/@exemple', pieces: [piece] });
  assert.strictEqual(rep.message.auteur, 'louis'); assert.strictEqual(rep.message.pieces[0].genre, 'video');
  assert.ok(/\/object\/sign\/messages\/conv\//.test(rep.message.pieces[0].url), 'lu par un lien signé');
  assert.ok(!JSON.stringify(rep.message).includes('"chemin"'), 'la page ne voit jamais le chemin des fichiers');
  // elle : le compteur, puis la conversation ouverte ; le direct ne rend que le nouveau
  assert.strictEqual((await api('GET', { op: 'messages_etat' })).d.non_lus, 1);
  assert.strictEqual((await api('GET', { op: 'etat' })).d.moi.messages_non_lus, 1, 'le compteur est là dès l\'ouverture du studio');
  vueElle = await api('GET', { op: 'messages', lire: '1' });
  assert.strictEqual(vueElle.d.messages.length, 3); assert.strictEqual(vueElle.d.non_lus, 0);
  assert.strictEqual((await api('GET', { op: 'messages_etat' })).d.non_lus, 0);
  assert.strictEqual((await ADM.agir(db, 'crea_messages', { id: mila.id })).vu_jusqua, rep.message.id, 'Louis voit qu\'elle a lu');
  const apresTout = vueElle.d.messages[2].id;
  assert.strictEqual((await api('GET', { op: 'messages', apres: String(apresTout), lire: '1' })).d.messages.length, 0, 'rien de neuf');
  // elle envoie une photo et sa vidéo du studio, prête en français
  const envP = await api('POST', { op: 'message_envoi', nom: 'Écran.PNG', type: 'image/png', taille: 2e5 });
  assert.strictEqual(envP.code, 200, JSON.stringify(envP.d)); STOCK.arrives.add(envP.d.chemin);
  await db.update('hq_crea_videos', { status: 'prete', rendus: { fr: { etat: 'fini', fichiers: ['video.mp4', 'vignette.jpg'] } } }, { eq: { id: vVoix } });
  r = await api('POST', { op: 'message', texte: 'Voilà ma vidéo, et une capture.', pieces: [{ chemin: envP.d.chemin, nom: 'Écran.PNG', type: 'image/png', taille: 2e5 }], video: { id: vVoix, langue: 'fr' } });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.message.pieces.map((p) => p.genre), ['image', 'studio']);
  const ps = r.d.message.pieces[1];
  assert.ok(/\/object\/sign\/studio\/crea\/\d+\/\d+\/fr\/video\.mp4/.test(ps.url) && /vignette\.jpg/.test(ps.vignette) && ps.langue === 'fr', 'sa vidéo du studio, lisible par Louis');
  assert.strictEqual((await api('POST', { op: 'message', video: { id: vVoix, langue: 'de' } })).code, 400, 'une langue pas prête');
  assert.strictEqual((await db.select('hq_messages', { eq: { to_id: 'louis', kind: 'alerte' } })).length, alertesAvant + 2, 'une nouvelle série : Louis prévenu');
  // ce qui ne passe pas
  assert.strictEqual((await api('POST', { op: 'message_envoi', nom: 'virus.exe', type: 'application/x-msdownload', taille: 1000 })).code, 400);
  assert.strictEqual((await api('POST', { op: 'message_envoi', nom: 'gros.mp4', type: 'video/mp4', taille: 300 * 1048576 })).code, 400, '200 Mo au plus');
  r = await api('POST', { op: 'message', texte: 'x', pieces: [{ chemin: 'conv/999/202611/aaaaaaaaaaaa-x.mp4', nom: 'x.mp4', type: 'video/mp4' }] });
  assert.strictEqual(r.code, 400, 'un fichier d\'une autre conversation est refusé');
  assert.strictEqual((await api('POST', { op: 'message', texte: '   ' })).code, 400, 'un message vide');
  assert.strictEqual((await api('POST', { op: 'message', texte: 'Coucou' }, { origine: 'https://ailleurs.example' })).code, 403, 'seulement depuis la page du studio');
  // par la tour : les mêmes opérations passent par les actions de Louis (lib/actions.js)
  assert.strictEqual((await require('../lib/actions').agir('crea_messages', { id: mila.id })).messages.length, 4, 'la tour lit la conversation');
  // chacune ne voit que sa conversation
  assert.strictEqual((await MSG.lister(db, lea.id, 'createur')).messages.length, 0, 'Léa ne voit rien de la conversation de Mila');
  const vueLea = await api('GET', { op: 'messages' }, { cookie: coLea, garder: false });
  assert.ok(vueLea.code !== 200 || !vueLea.d.messages.some((m) => /Coucou Louis/.test(m.texte)), 'pas même par sa session');
  // le ménage : après 60 jours, le fichier part, le texte et le nom restent
  await db.update('hq_crea_messages', { created_at: new Date(Date.now() - 61 * 86400000).toISOString() }, { eq: { id: rep.message.id } });
  assert.strictEqual(await MSG.menage(db), 1); assert.ok(STOCK.msgEffaces.indexOf(env.chemin) >= 0);
  const pm = (await api('GET', { op: 'messages' })).d.messages.find((m) => m.id === rep.message.id);
  assert.ok(pm.texte && pm.pieces[0].expire && !pm.pieces[0].url && pm.pieces[0].nom === 'Mon exemple TikTok.MOV', 'le texte et le nom du fichier restent');

  // 29. les clips (16 nov.) : elle colle un prompt de réalisateur (deux chevaliers à Monaco, des plans minutés, des
  //     sons) ; Lou le découpe en plans, fait une image de référence par personnage puis l'image clé de chaque plan à
  //     partir de ces références (les mêmes chevaliers partout) ; elle retouche une image, retire un plan, refait un
  //     personnage, accepte le prix du tournage ; chaque plan est filmé, ses bruitages ajoutés, la musique créée ;
  //     l'usine reçoit les plans, la musique et le style de montage. Puis : le remontage, sa musique à elle, le budget
  //     du clip, Seedance, et le calage des coupes sur le rythme.
  const CLIP = require('../lib/createurs/clip');
  CLIP.reglerAttente(0);
  const PROMPT_CLIP = 'Fast-cut cinematic montage in the style of a luxury rap music video, filmed in Monaco. Hard cut between every shot, fast rhythm.\n\nCHARACTERS (identical in every shot): two medieval knights in full plate armor with closed great helms.\n\nShot 1 (3s): Place du Casino, a matte black Lamborghini.\nShot 2 (3s): The scissor doors rise and the two knights step out.\nShot 3 (2s): Knight B slaps a stack of euro banknotes.\nShot 4 (3s): Sunset, smoke pours out of the eye slits. Cut to black.\n\nSound: engine roar, champagne pop, lighter click. No music, no voices.';
  const proche = (a, b) => Math.abs(a - b) < 1e-4;
  // le prix avant le découpage : les durées sont lues dans son prompt
  assert.deepStrictEqual(CLIP.dureesDuPrompt(PROMPT_CLIP), [3, 3, 2, 3]);
  const est = CLIP.estimer({ qualite: 'hd', prompt: PROMPT_CLIP, musique: 'ia' });
  assert.deepStrictEqual([est.plans, est.secondes, est.musique], [4, 11, 0.6]);
  assert.ok(proche(est.video, (4.2 * 3 + 3.2) * 0.08) && proche(est.images, 6 * 0.07), JSON.stringify(est));
  const estC = CLIP.estimer({ qualite: 'cinema', prompt: PROMPT_CLIP });
  assert.ok(estC.sons === 0 && proche(estC.video, 16 * 0.48), 'Seedance : 4 secondes au moins par plan, les sons du film compris');
  // un prompt minuté garde sa durée même si « 60 s » est choisi : aucun plan inventé en plus (45 $ au lieu de 22 en Cinéma)
  const est60 = CLIP.estimer({ qualite: 'cinema', prompt: PROMPT_CLIP, duree: '60', musique: 'ia' });
  assert.deepStrictEqual([est60.plans, est60.secondes], [4, 11], 'le minutage du prompt passe avant la durée choisie');
  assert.strictEqual(CLIP.estimer({ qualite: 'hd', prompt: 'Two knights in Monaco, a luxury rap clip, no timings given.', duree: '60' }).plans, 22, 'sans minutage, la durée choisie décide');
  const prep60 = await CLIP.preparer({ id: 1, secrets: { fal: 'cle' } }, { prompt: PROMPT_CLIP, duree: '60' });
  assert.strictEqual(prep60.clip.duree, 'auto', 'un prompt minuté part avec sa propre durée');
  assert.strictEqual((await CLIP.preparer({ id: 1, secrets: { fal: 'cle' } }, { prompt: 'Two knights in Monaco, a luxury rap clip, no timings given.', duree: '45' })).clip.duree, '45');
  r = await api('GET', { op: 'etat' });
  assert.strictEqual(r.d.catalogue.clip.qualites.hd.seconde, 0.08); assert.strictEqual(r.d.catalogue.clip.qualites.cinema.son, true); assert.ok(r.d.catalogue.clip.montages.zooms);
  // le découpage passé au tamis : 16 plans et 60 secondes au plus
  const long = E.nettoyerStoryboard({ elements: [], plans: Array.from({ length: 20 }, (_, i) => ({ duree: 9, image: 'shot ' + i })) });
  assert.strictEqual(long.plans.length, 16); assert.ok(long.plans.reduce((a, p) => a + p.duree, 0) <= 60.01, '60 secondes au plus');
  assert.throws(() => E.nettoyerStoryboard({ plans: [] }), /aucun plan/);
  // sa musique à elle : un lien d'envoi droit dans le stockage
  r = await api('POST', { op: 'clip_son_envoi', nom: 'Mon Son Préféré.MP3', type: 'audio/mpeg', taille: 4e6 });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.ok(new RegExp('^crea/' + mila.id + '/sons/[a-f0-9]{12}-mon-son-prefere\\.mp3$').test(r.d.chemin), r.d.chemin);
  assert.ok(/\/object\/upload\/sign\/studio\/crea\//.test(r.d.url) || STOCK.envoyes.some((x) => x === r.d.chemin), 'un lien d\'envoi vers l\'espace « studio »');
  const sonMila = r.d.chemin;
  assert.strictEqual((await api('POST', { op: 'clip_son_envoi', nom: 'film.mp4', type: 'video/mp4', taille: 1e6 })).code, 400, 'pas un son');
  assert.strictEqual((await api('POST', { op: 'clip_son_envoi', nom: 'long.wav', type: 'audio/wav', taille: 40 * 1048576 })).code, 400, '30 Mo au plus');
  r = await api('POST', { op: 'creer', genre: 'clip', prompt: PROMPT_CLIP, musique: { source: 'fichier', chemin: sonMila, nom: 'Mon son' } });
  assert.strictEqual(r.code, 400); assert.ok(/pas arrivé/.test(r.d.erreur), 'un fichier pas arrivé est refusé');
  assert.strictEqual((await api('POST', { op: 'creer', genre: 'clip', prompt: 'trop court' })).code, 400);
  assert.strictEqual((await api('POST', { op: 'creer', genre: 'clip', prompt: PROMPT_CLIP, musique: { source: 'fichier', chemin: 'crea/999/sons/aaaaaaaaaaaa-x.mp3' } })).code, 400, 'le fichier d\'une autre');
  // le clip : vertical, HD, zooms tendance, bruitages, musique créée, elle valide les images avant le tournage
  r = await api('POST', { op: 'creer', genre: 'clip', prompt: PROMPT_CLIP, format: '9:16', qualite: 'hd', montage: 'zooms', bruitages: true, valider: true, duree: 'auto', musique: { source: 'ia', idee: 'trap sombre et luxueuse' } });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const vClip = r.d.video.id;
  assert.strictEqual(r.d.video.plan.genre, 'clip'); assert.strictEqual(r.d.video.statut, 'Découpage en plans'); assert.deepStrictEqual(r.d.video.langues, ['fr']);
  assert.ok(proche(r.d.video.plan.clip.budget, 0.42 * 1.5 + 0.1), 'au lancement, le budget des images (elle valide avant le tournage)');
  const nFal0 = FALM.envois.length;
  let vc = await jusqua(vClip, 'relecture', 14);
  const decoupe = CLAUDE.appels.filter((x) => x.outil === 'decouper_clip').pop();
  assert.ok(/Fidélité/.test(decoupe.system) && decoupe.prompt.includes('Shot 3 (2s)') && /trap sombre/.test(decoupe.prompt), 'son prompt et sa musique vont à Lou');
  assert.strictEqual(vc.status, 'relecture', JSON.stringify(vc.etape)); assert.strictEqual(vc.statut, 'Images à valider');
  const sb = vc.plan.clip.storyboard;
  assert.strictEqual(sb.plans.length, 4); assert.deepStrictEqual(sb.plans[2].elements, ['B'], 'un élément inconnu est retiré'); assert.strictEqual(sb.plans[3].accent, -1, 'un moment fort hors du plan est oublié');
  assert.deepStrictEqual(sb.hashtags, ['monaco', 'ia', 'chevaliers']); assert.strictEqual(vc.titre, 'Les chevaliers de Monaco');
  // une référence par chevalier (en pied, en 2K pour la HD), puis l'image clé de chaque plan avec les références de ses chevaliers
  const envImages = FALM.envois.slice(nFal0);
  const refsEnv = envImages.filter((x) => x.modele === 'google/nano-banana-2.1');
  const clesEnv = envImages.filter((x) => x.modele === 'google/nano-banana-2.1/edit');
  assert.strictEqual(refsEnv.length, 3, 'deux références, et le plan sans personnage'); assert.strictEqual(clesEnv.length, 3, 'trois plans avec des chevaliers');
  assert.ok(refsEnv.filter((x) => /Character reference image of Knight/.test(x.corps.prompt)).every((x) => x.corps.aspect_ratio === '3:4' && x.corps.resolution === '2K'));
  const cleDeux = clesEnv.find((x) => /stepping out/.test(x.corps.prompt));
  assert.strictEqual(cleDeux.corps.image_urls.length, 2); assert.ok(/^Reference image 1 shows Knight A\. Reference image 2 shows Knight B\./.test(cleDeux.corps.prompt), cleDeux.corps.prompt.slice(0, 120));
  assert.ok(cleDeux.corps.aspect_ratio === '9:16' && /never visible/.test(cleDeux.corps.prompt) && /ARRI Alexa/.test(cleDeux.corps.prompt) && /no text/.test(cleDeux.corps.prompt));
  assert.strictEqual(cleDeux.corps.image_urls[0], vc.plan.clip.gen.refs.find((x) => x.id === 'A').url, 'la référence du chevalier A en premier');
  const planVide = refsEnv.find((x) => /Lamborghini with gold rims stopping/.test(x.corps.prompt));
  assert.ok(planVide && !planVide.corps.image_urls && planVide.corps.aspect_ratio === '9:16', 'un plan sans personnage : sans référence');
  assert.ok(proche(vc.plan.clip.gen.cout, 0.42), 'six images à 7 centimes');
  const aPayer1 = [3, 3, 2, 3.5].reduce((a, d) => a + FAL.prixPlan('hd', d) + FAL.prixBruitages(FAL.dureePlan('hd', d)), 0) + 0.6;
  assert.ok(proche(vc.plan.clip.a_payer, aPayer1), 'à payer pour tourner : ' + vc.plan.clip.a_payer + ' (attendu ' + aPayer1 + ')');
  // elle refait l'image du plan 3 avec une consigne : seule celle-là repart, puis le clip revient à valider
  const nFal1 = FALM.envois.length;
  r = await api('POST', { op: 'clip_plan', id: vClip, i: 2, refaire: true, consigne: 'plus de billets, lumière plus dure' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.status, 'realisation');
  vc = await jusqua(vClip, 'relecture', 8);
  const refaite = FALM.envois.slice(nFal1);
  assert.strictEqual(refaite.length, 1, 'une seule image refaite'); assert.ok(/Change requested: plus de billets/.test(refaite[0].corps.prompt));
  assert.ok(proche(vc.plan.clip.budget, 0.73 + 0.07), 'le budget monte du prix de l\'image');
  // elle retire le dernier plan, raccourcit le deuxième (rien ne repart)
  r = await api('POST', { op: 'clip_plan', id: vClip, i: 3, retirer: true });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.video.status, 'relecture'); assert.strictEqual(r.d.video.plan.clip.storyboard.plans.length, 3);
  r = await api('POST', { op: 'clip_plan', id: vClip, i: 1, duree: 2.5 });
  assert.strictEqual(r.d.video.status, 'relecture'); assert.strictEqual(r.d.video.plan.clip.storyboard.plans[1].duree, 2.5);
  // elle refait le chevalier chrome : sa référence et les images où il apparaît
  const nFal2 = FALM.envois.length;
  r = await api('POST', { op: 'clip_reference', id: vClip, element: 'B', consigne: 'chrome plus brillant' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  vc = await jusqua(vClip, 'relecture', 10);
  const refaitesB = FALM.envois.slice(nFal2);
  assert.strictEqual(refaitesB.length, 3, 'la référence et ses deux plans'); assert.ok(/chrome plus brillant/.test(refaitesB[0].corps.prompt));
  // le tournage, au prix affiché
  const prixTournage = vc.plan.clip.a_payer;
  r = await api('POST', { op: 'valider', id: vClip, accepte: prixTournage - 0.5 });
  assert.strictEqual(r.code, 400); assert.ok(/a changé/.test(r.d.erreur));
  r = await api('POST', { op: 'valider', id: vClip, accepte: prixTournage });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.etape.quoi, 'tournage');
  const nFal3 = FALM.envois.length;
  vc = await jusqua(vClip, 'fabrication', 14);
  assert.strictEqual(vc.status, 'fabrication', JSON.stringify(vc.etape));
  const tournage = FALM.envois.slice(nFal3);
  const filmes = tournage.filter((x) => x.modele === 'minimax/h3-max-turbo/image-to-video');
  assert.strictEqual(filmes.length, 3);
  assert.ok(filmes.every((x) => x.corps.resolution === '1080P' && /^https:\/\/v3\.fal\.media\/files\/i\//.test(x.corps.image_url)), 'en 1080p, à partir des images clés');
  assert.deepStrictEqual(filmes.map((x) => x.corps.duration).sort(), [2.5, 3, 3.5], 'un peu plus long que le plan à l\'écran');
  const bruits = tournage.filter((x) => x.modele === 'fal-ai/mmaudio-v2');
  assert.strictEqual(bruits.length, 3); assert.ok(bruits.every((x) => /^https:\/\/v3b\.fal\.media\/files\/v\//.test(x.corps.video_url) && /music/.test(x.corps.negative_prompt)), 'les bruitages collés à chaque plan filmé');
  assert.ok(bruits.some((x) => /engine roar/.test(x.corps.prompt)));
  const mus = tournage.filter((x) => x.modele === 'elevenlabs/music/v2');
  assert.strictEqual(mus.length, 1); assert.strictEqual(mus[0].corps.force_instrumental, true);
  assert.strictEqual(mus[0].corps.music_length_ms, 9800, 'la durée du clip, le noir final et une fin');
  assert.ok(/808/.test(mus[0].corps.prompt) && /no vocals/i.test(mus[0].corps.prompt));
  assert.deepStrictEqual(FALM.ailleurs, [], 'la clé fal ne part que chez fal');
  // l'usine : les plans (avec leurs bruitages), la musique, le style de montage
  assert.ok(GH.montages.some((m) => m.video === String(vClip) && m.langue === 'fr'), 'le montage est lancé');
  uc = await appelUsine('GET', { op: 'montage', video: String(vClip), langue: 'fr' });
  assert.strictEqual(uc.code, 200, JSON.stringify(uc.d)); assert.strictEqual(uc.d.genre, 'clip');
  const jetonClip = uc.d.jeton, cc = uc.d.clip;
  assert.deepStrictEqual([cc.montage, cc.format, cc.fin_noir, cc.bruitages], ['zooms', '9:16', true, true]);
  assert.deepStrictEqual(cc.plans.map((p) => p.duree), [3, 2.5, 2]);
  assert.ok(cc.plans.every((p) => p.type === 'video' && bruits.some((b) => p.url === 'https://v3b.fal.media/files/v/' + b.id + '.mp4')), 'chaque plan avec ses bruitages');
  assert.deepStrictEqual(cc.plans.map((p) => p.effet), ['aucun', 'secousse', 'zoom']); assert.strictEqual(cc.plans[1].accent, 1.2);
  assert.ok(/^https:\/\/v3b\.fal\.media\/files\/a\//.test(cc.musique.url), 'la musique créée');
  assert.ok(cc.plans.every((p) => M.adresseAutorisee(new URL(p.url))) && M.adresseAutorisee(new URL(cc.musique.url)), 'l\'usine accepte ces adresses');
  uc = await appelUsine('POST', { op: 'montage_televerser', video: vClip, langue: 'fr', jeton: jetonClip, fichiers: [{ nom: 'video.mp4', type: 'video/mp4', taille: 3e7 }, { nom: 'vignette.jpg', type: 'image/jpeg', taille: 1e5 }] });
  assert.strictEqual(uc.code, 200, JSON.stringify(uc.d));
  uc = await appelUsine('POST', { op: 'montage_fini', video: vClip, langue: 'fr', jeton: jetonClip, ok: true, duree: 8.3, taille: 3e7, secondes: 80, fichiers: ['video.mp4', 'vignette.jpg'] });
  assert.strictEqual(uc.code, 200); assert.strictEqual(uc.d.statut, 'prete');
  vc = (await api('GET', { op: 'video', id: vClip })).d.video;
  assert.strictEqual(vc.status, 'prete'); assert.ok(vc.liens.fr['video.mp4'] && vc.liens.fr.telecharger);
  assert.ok(vc.cout_usd > 1, 'le coût du clip compte (Claude et fal) : ' + vc.cout_usd);
  assert.ok(!JSON.stringify(vc).includes('queue.fal.run'), 'jamais les adresses de suivi');
  assert.strictEqual((await api('GET', { op: 'videos' })).d.videos.find((x) => x.id === vClip).genre, 'clip');
  // le remontage : un autre style, sans musique ; les plans filmés sont repris, rien ne repart chez fal
  const nFal4 = FALM.envois.length, nMontages = GH.montages.length;
  r = await api('POST', { op: 'refaire', id: vClip, montage: 'rap', musique: { source: 'aucune' } });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  vc = await jusqua(vClip, 'fabrication', 4);
  assert.strictEqual(vc.status, 'fabrication'); assert.strictEqual(FALM.envois.length, nFal4, 'rien ne repart chez fal'); assert.strictEqual(GH.montages.length, nMontages + 1);
  uc = await appelUsine('GET', { op: 'montage', video: String(vClip), langue: 'fr' });
  assert.strictEqual(uc.d.clip.montage, 'rap'); assert.strictEqual(uc.d.clip.musique, null);
  // sa musique à elle, sans valider les images : le tournage part tout seul (dans le budget accepté), en 768p ; la
  // musique passe à l'usine par un lien de lecture, à partir de la seconde choisie
  STOCK.arrives.add(sonMila);
  r = await api('POST', { op: 'creer', genre: 'clip', prompt: PROMPT_CLIP, qualite: 'rapide', montage: 'rap', valider: false, musique: { source: 'fichier', chemin: sonMila, nom: 'Mon son', debut: 12.5 } });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const vClip2 = r.d.video.id;
  assert.ok(r.d.video.plan.clip.budget > 1, 'sans validation : le budget de tout le clip');
  vc = await jusqua(vClip2, 'fabrication', 20);
  assert.strictEqual(vc.status, 'fabrication', JSON.stringify(vc.etape));
  uc = await appelUsine('GET', { op: 'montage', video: String(vClip2), langue: 'fr' });
  assert.ok(/\/object\/sign\/studio\/crea\/\d+\/sons\/[a-f0-9]{12}-mon-son-prefere\.mp3/.test(uc.d.clip.musique.url) && uc.d.clip.musique.debut === 12.5, 'sa musique, à partir de 12,5 s');
  assert.ok(M.adresseAutorisee(new URL(uc.d.clip.musique.url)), 'l\'usine accepte le lien de sa musique');
  assert.ok(FALM.envois.filter((x) => x.modele === 'minimax/h3-max-turbo/image-to-video').slice(-4).every((x) => x.corps.resolution === '768P'), 'rapide : en 768p');
  // le budget du clip : atteint, le clip attend ; elle accepte ce qu'il faut, il repart (Seedance : les sons du film)
  r = await api('POST', { op: 'creer', genre: 'clip', prompt: PROMPT_CLIP, qualite: 'cinema', valider: true, musique: { source: 'aucune' } });
  const vClip3 = r.d.video.id;
  vc = await jusqua(vClip3, 'relecture', 14);
  r = await api('POST', { op: 'valider', id: vClip3, accepte: vc.plan.clip.a_payer });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const ligne3 = await db.one('hq_crea_videos', { eq: { id: vClip3 } });
  await db.update('hq_crea_videos', { plan: Object.assign({}, ligne3.plan, { clip: Object.assign({}, ligne3.plan.clip, { budget: Number(ligne3.plan.clip.gen.cout) + 2 }) }) }, { eq: { id: vClip3 } });
  const nBruits = FALM.envois.filter((x) => x.modele === 'fal-ai/mmaudio-v2').length;
  vc = await jusqua(vClip3, 'fabrication', 3);
  assert.strictEqual(vc.etape.bloque, 'budget_clip', JSON.stringify(vc.etape)); assert.ok(/accepte un peu plus/.test(vc.etape.erreur));
  const seed = FALM.envois.filter((x) => x.modele === 'bytedance/seedance-2.5/image-to-video');
  assert.strictEqual(seed.length, 1, 'un plan est parti, le suivant dépassait');
  assert.ok(seed[0].corps.duration === '4' && seed[0].corps.generate_audio === true && seed[0].corps.resolution === '720p', 'Seedance : 4 secondes, les sons du film');
  assert.ok(/Sound: engine roar/.test(seed[0].corps.prompt) && /No music/.test(seed[0].corps.prompt));
  assert.strictEqual((await api('POST', { op: 'clip_budget', id: vClip3, accepte: 0.1 })).code, 400, 'au prix affiché seulement');
  const resteClip = (await api('GET', { op: 'video', id: vClip3 })).d.video.plan.clip.a_payer;
  assert.ok(proche(resteClip, 3 * 4 * 0.48), 'il reste trois plans à filmer : ' + resteClip);
  r = await api('POST', { op: 'clip_budget', id: vClip3, accepte: resteClip });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.ok(!r.d.video.etape.bloque);
  vc = await jusqua(vClip3, 'fabrication', 14);
  assert.strictEqual(vc.status, 'fabrication', JSON.stringify(vc.etape));
  assert.strictEqual(FALM.envois.filter((x) => x.modele === 'fal-ai/mmaudio-v2').length, nBruits, 'Seedance : pas de bruitages à part');
  // supprimer un clip efface aussi sa musique
  await api('POST', { op: 'supprimer', id: vClip2 });
  assert.ok(STOCK.effaces.indexOf(sonMila) >= 0, 'sa musique part avec le clip');
  // l'usine : les coupes sur le rythme et les effets (sans ffmpeg)
  const UC = require('../usine/clip');
  const ry = { beats: [0.4, 0.83, 1.26, 1.69, 2.11, 2.54, 2.97, 3.4, 3.83, 4.26, 4.69, 5.11, 5.54, 5.97, 6.4, 6.83], forts: [0.4, 2.11, 3.83, 5.54], periode: 0.4286, drop: 3.83 };
  assert.deepStrictEqual(UC.calerCoupes([3, 3, 2], [3.4, 3.4, 2.4], ry).map((x) => Math.round((x.debut + x.duree) * 100) / 100), [2.97, 5.97, 7.97], 'chaque coupe sur le temps le plus proche');
  assert.deepStrictEqual(UC.calerCoupes([3, 2], [5, 5], null).map((x) => x.duree), [3, 2], 'sans musique : les durées de son prompt');
  assert.strictEqual(UC.calerCoupes([3], [1.5], null)[0].duree, 1.5, 'jamais plus long que ce qui est filmé');
  const eZ = UC.effetsPlan({ effet: 'secousse', accent: 1.2 }, { debut: 2.97, duree: 3 }, ry, 'zooms', null, false);
  assert.ok(eZ.push > 0 && eZ.punchs[0][0] === 0, 'zooms : la caméra avance, la coupe claque');
  assert.ok(eZ.punchs.some((p) => Math.abs(p[0] - 0.86) < 0.01 && p[1] >= 0.18) && eZ.flashs.length === 1, 'le drop : grand zoom et flash');
  assert.ok(eZ.secousses.some((x) => x[0] === 1.2), 'la secousse sur le moment fort');
  const eN = UC.effetsPlan({ effet: 'secousse', accent: 1.2 }, { debut: 0, duree: 3 }, { beats: [], forts: [] }, 'net', null, false);
  assert.deepStrictEqual([eN.push, eN.punchs.length, eN.secousses.length], [0, 0, 0], 'coupes franches : aucun effet');
  const ex = UC.expressions(eZ, 3);
  assert.ok(/zoom/.test(ex.x) && /exp\(/.test(ex.z) && /sin\(/.test(ex.x) && /n\/30/.test(ex.flash), 'les expressions de zoompan et du flash');

  // 30. le compte de Louis dans le studio (16 nov.) : il fait ses vidéos comme les créatrices, et sa messagerie va vers
  //     elles. Il envoie une de ses vidéos prêtes (une ou plusieurs langues, à une ou plusieurs créatrices, avec un mot),
  //     copiée dans l'espace « messages » de chaque conversation avec sa vignette et le texte de sa publication ; il leur
  //     écrit, joint des fichiers, lit leurs réponses, voit qui lui a écrit. Aucune créatrice n'a ces portes.
  const coMila = COOKIE;
  const louisCree = await ADM.agir(db, 'crea_creer', { prenom: 'Louis' });
  assert.strictEqual(louisCree.identifiant, 'louis');
  COOKIE = null;
  r = await api('POST', { op: 'invitation', code: louisCree.code, mdp: 'le studio de louis 2026' });
  assert.strictEqual(r.code, 200);
  const louisRow = await db.one('hq_createurs', { eq: { identifiant: 'louis' } });
  const coLouis = COOKIE;
  r = await api('GET', { op: 'etat' });
  assert.strictEqual(r.d.moi.louis, true, 'son compte est reconnu');
  assert.strictEqual((await api('GET', { op: 'etat' }, { cookie: coMila, garder: false })).d.moi.louis, false, 'une créatrice n\'est pas Louis');
  // ses conversations : les créatrices actives ou invitées, ni lui-même ni un compte en pause
  const samia = await db.one('hq_createurs', { eq: { identifiant: 'samia' } });
  await ADM.agir(db, 'crea_statut', { id: samia.id, statut: 'suspendue' });
  const convs = (await api('GET', { op: 'conversations' })).d.conversations;
  assert.deepStrictEqual(convs.map((x) => x.prenom), ['Léa', 'Mila'], 'les créatrices, ni lui ni un compte en pause');
  const cMila = convs.find((x) => x.id === mila.id);
  assert.ok(Array.isArray(cMila.langues) && cMila.langues.length && cMila.dernier && cMila.dernier.id, 'ses langues et son dernier message');
  const attendus = (await ADM.agir(db, 'crea_liste', {})).createurs.find((x) => x.id === mila.id).messages_non_lus;
  assert.ok(attendus >= 1, 'Mila avait écrit sans réponse');
  assert.strictEqual(cMila.non_lus, attendus, 'ce que Mila lui a écrit et qu\'il n\'a pas lu');
  assert.strictEqual((await api('GET', { op: 'etat' })).d.moi.messages_non_lus, attendus, 'son compteur : toutes les créatrices');
  let et = (await api('GET', { op: 'messages_etat' })).d;
  assert.strictEqual(et.non_lus, attendus); assert.strictEqual(et.par[mila.id], attendus, 'et qui lui a écrit');
  // une de ses vidéos, prête en français et en allemand (le japonais est encore à l'usine)
  const [vL] = await db.insert('hq_crea_videos', {
    createur_id: louisRow.id, status: 'prete', sujet: 'flamants', titre: 'Les flamants roses naissent *gris*', langue_source: 'fr', langues: ['fr', 'de', 'ja'],
    script: { titre: 'Les flamants roses naissent gris', description: 'Leur couleur vient de ce qu\'ils mangent.\nTu le savais ?', hashtags: ['flamants', 'nature'] },
    traductions: { de: { titre: 'Flamingos werden grau geboren', description: 'Ihre Farbe kommt vom Essen.', hashtags: ['flamingo'] } },
    rendus: { fr: { etat: 'fini', duree: 19.2, taille: 4200000, fichiers: ['video.mp4', 'vignette.jpg', 'sous-titres.srt'] }, de: { etat: 'fini', duree: 19.6, fichiers: ['video.mp4', 'vignette.jpg'] }, ja: { etat: 'demande' } }
  });
  const copiesAvant = STOCK.copies.length;
  r = await api('POST', { op: 'envoyer_video', id: vL.id, a: [mila.id], langues: ['fr', 'de'], texte: 'Regarde ce que donne le studio maintenant !\nDis-moi ce que tu en penses.' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.envois.map((x) => x.prenom), ['Mila']);
  const msgL = r.d.envois[0].message;
  assert.strictEqual(msgL.auteur, 'louis'); assert.ok(/maintenant !\nDis-moi/.test(msgL.texte), 'son mot, avec ses retours à la ligne');
  assert.deepStrictEqual(msgL.pieces.map((p) => [p.genre, p.de, p.langue]), [['studio', 'louis', 'fr'], ['studio', 'louis', 'de']]);
  const pf = msgL.pieces[0];
  assert.ok(new RegExp('/object/sign/messages/conv/' + mila.id + '/\\d{6}/[a-f0-9]{12}-les-flamants-roses-naissent-gris-fr\\.mp4\\?').test(pf.url), 'une copie dans la conversation de Mila : ' + pf.url);
  assert.ok(/-fr\.jpg\?token/.test(pf.vignette), 'avec sa vignette');
  assert.ok(/[?&]download=Les-flamants-roses-naissent-gris-fr\.mp4$/.test(pf.telecharger), 'à télécharger sous son titre : ' + pf.telecharger);
  assert.strictEqual(pf.duree, 19); assert.strictEqual(pf.titre, 'Les flamants roses naissent *gris*'); assert.strictEqual(pf.format, '9:16', 'sa taille connue avant qu\'elle charge');
  assert.strictEqual(pf.publication.titre, 'Les flamants roses naissent gris'); assert.deepStrictEqual(pf.publication.hashtags, ['flamants', 'nature']);
  assert.ok(/mangent\.\nTu le savais/.test(pf.publication.description), 'le texte de la publication, pour la publier');
  assert.strictEqual(msgL.pieces[1].publication.titre, 'Flamingos werden grau geboren', 'le texte de chaque langue');
  assert.ok(!/"(chemin|vignette_chemin|compte)"/.test(JSON.stringify(r.d)), 'jamais un chemin de fichier dans la page');
  const cp = STOCK.copies.slice(copiesAvant);
  assert.strictEqual(cp.length, 4, 'deux langues : la vidéo et la vignette de chacune');
  assert.ok(cp.every((x) => x.bucketId === 'studio' && x.destinationBucket === 'messages' && new RegExp('^conv/' + mila.id + '/').test(x.destinationKey)), 'copiées chez Supabase, du studio vers sa conversation');
  assert.ok(cp.some((x) => x.sourceKey === 'crea/' + louisRow.id + '/' + vL.id + '/fr/video.mp4'));
  // Mila : le compteur, puis la vidéo dans ses messages, prête à regarder, télécharger, publier
  assert.strictEqual((await api('GET', { op: 'messages_etat' }, { cookie: coMila, garder: false })).d.non_lus, 1, 'Mila : un message de Louis');
  const vueMila = await api('GET', { op: 'messages', lire: '1' }, { cookie: coMila, garder: false });
  const recu = vueMila.d.messages.find((m) => m.id === msgL.id);
  assert.ok(recu && recu.auteur === 'louis' && recu.pieces[0].url && recu.pieces[0].telecharger && recu.pieces[0].publication.hashtags.length, 'Mila la voit dans ses messages');
  // Louis ouvre la conversation de Mila depuis son studio : elle passe en lue, il voit que Mila a lu
  let convL = await api('GET', { op: 'messages', avec: String(mila.id), lire: '1' });
  assert.strictEqual(convL.code, 200, JSON.stringify(convL.d)); assert.strictEqual(convL.d.avec, mila.id);
  assert.ok(convL.d.messages.some((m) => m.id === msgL.id)); assert.strictEqual(convL.d.non_lus, 0, 'ouverte, la conversation est lue');
  assert.strictEqual(convL.d.vu_jusqua, msgL.id, 'il voit que Mila a lu');
  assert.strictEqual((await api('GET', { op: 'messages_etat' })).d.non_lus, 0);
  assert.strictEqual((await ADM.agir(db, 'crea_liste', {})).createurs.find((x) => x.id === mila.id).messages_non_lus, 0, 'lu dans son studio, lu dans la tour');
  // il écrit à Léa depuis son studio, avec une vidéo de son téléphone : le fichier va dans la conversation de Léa
  const envL = await api('POST', { op: 'message_envoi', avec: lea.id, nom: 'Mon montage.mp4', type: 'video/mp4', taille: 8e6 });
  assert.strictEqual(envL.code, 200, JSON.stringify(envL.d));
  assert.ok(new RegExp('^conv/' + lea.id + '/\\d{6}/[a-f0-9]{12}-mon-montage\\.mp4$').test(envL.d.chemin), envL.d.chemin);
  STOCK.arrives.add(envL.d.chemin);
  r = await api('POST', { op: 'message', avec: lea.id, texte: 'Une vidéo que j\'ai faite', pieces: [{ chemin: envL.d.chemin, nom: 'Mon montage.mp4', type: 'video/mp4', taille: 8e6 }] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.message.auteur, 'louis');
  assert.strictEqual((await MSG.lister(db, lea.id, 'createur')).non_lus, 1, 'Léa a un message de Louis');
  r = await api('POST', { op: 'message', avec: mila.id, texte: 'x', pieces: [{ chemin: envL.d.chemin, nom: 'x.mp4', type: 'video/mp4' }] });
  assert.strictEqual(r.code, 400, 'un fichier de la conversation de Léa ne part pas chez Mila');
  // Mila répond : Louis voit qui lui a écrit, et il est prévenu dans la tour comme avant
  r = await api('POST', { op: 'message', texte: 'Trop bien la vidéo !' }, { cookie: coMila, garder: false });
  assert.strictEqual(r.code, 200);
  et = (await api('GET', { op: 'messages_etat' })).d;
  assert.strictEqual(et.non_lus, 1); assert.deepStrictEqual(et.par, { [mila.id]: 1 }, 'Louis voit qui lui a écrit');
  // à plusieurs d'un coup, sans mot
  r = await api('POST', { op: 'envoyer_video', id: vL.id, a: [mila.id, lea.id], langues: ['de'] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.deepStrictEqual(r.d.envois.map((x) => x.prenom), ['Mila', 'Léa']);
  assert.ok(r.d.envois.every((x) => x.message.texte === '' && x.message.pieces.length === 1 && x.message.pieces[0].langue === 'de'), 'juste la vidéo, une copie pour chacune');
  // ce qui ne part pas
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vL.id, a: [mila.id], langues: ['ja'] })).code, 400, 'une langue pas prête');
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vL.id, a: [mila.id], langues: [] })).code, 400, 'sans langue');
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vL.id, a: [], langues: ['fr'] })).code, 400, 'sans destinataire');
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vL.id, a: [louisRow.id], langues: ['fr'] })).code, 404, 'pas à lui-même');
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vL.id, a: [samia.id], langues: ['fr'] })).code, 400, 'un compte en pause ne reçoit rien');
  const vMila = (await db.select('hq_crea_videos', { eq: { createur_id: mila.id }, limit: 1 }))[0];
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vMila.id, a: [lea.id], langues: ['fr'] })).code, 404, 'seulement ses vidéos à lui');
  assert.strictEqual((await api('GET', { op: 'messages', avec: String(samia.id) })).code, 400, 'la conversation d\'un compte en pause');
  assert.strictEqual((await api('GET', { op: 'messages', avec: String(louisRow.id) })).code, 404, 'pas de conversation avec lui-même');
  assert.strictEqual((await api('GET', { op: 'messages' })).code, 404, 'une conversation à choisir');
  // les portes : une créatrice n'a ni ses conversations, ni l'envoi de vidéos, et « avec » ne change rien pour elle
  assert.strictEqual((await api('GET', { op: 'conversations' }, { cookie: coMila, garder: false })).code, 403, 'réservé au compte de Louis');
  assert.strictEqual((await api('POST', { op: 'envoyer_video', id: vMila.id, a: [lea.id], langues: ['fr'] }, { cookie: coMila, garder: false })).code, 403);
  r = await api('POST', { op: 'message', avec: lea.id, texte: 'Coucou Léa' }, { cookie: coMila, garder: false });
  assert.ok(!(await MSG.lister(db, lea.id, 'createur')).messages.some((m) => m.texte === 'Coucou Léa'), 'une créatrice n\'écrit qu\'à Louis');
  assert.strictEqual((await api('GET', { op: 'messages', avec: String(lea.id) }, { cookie: coMila, garder: false })).d.messages.some((m) => m.texte === 'Une vidéo que j\'ai faite'), false, 'ni ne lit la conversation d\'une autre');
  // la copie ne prend pas : la vidéo part quand même, lue depuis le studio de Louis (tant qu'elle y est)
  STOCK.copieRatee = true;
  r = await api('POST', { op: 'envoyer_video', id: vL.id, a: [lea.id], langues: ['fr'] });
  STOCK.copieRatee = false;
  assert.strictEqual(r.code, 200, 'une copie ratée n\'empêche pas l\'envoi');
  assert.ok(new RegExp('/object/sign/studio/crea/' + louisRow.id + '/' + vL.id + '/fr/video\\.mp4').test(r.d.envois[0].message.pieces[0].url), 'la vidéo de son studio à la place');
  // la tour : son compte est marqué, sans conversation avec lui-même (même avec un vieux message envoyé à lui-même)
  await db.insert('hq_crea_messages', { createur_id: louisRow.id, auteur: 'createur', texte: '', pieces: [{ genre: 'studio', video: vL.id, langue: 'fr', titre: 'x' }] });
  const tl = (await ADM.agir(db, 'crea_liste', {})).createurs;
  assert.strictEqual(tl.find((x) => x.id === louisRow.id).louis, true); assert.strictEqual(tl.find((x) => x.id === mila.id).louis, false);
  assert.strictEqual(tl.find((x) => x.id === louisRow.id).messages_non_lus, 0, 'pas de conversation avec lui-même');
  assert.strictEqual((await api('GET', { op: 'messages_etat' })).d.par[louisRow.id], undefined);
  // le ménage : après 60 jours, ses vidéos et leurs vignettes quittent la conversation, le message reste
  await db.update('hq_crea_messages', { created_at: new Date(Date.now() - 61 * 86400000).toISOString() }, { eq: { id: msgL.id } });
  const effAvant = STOCK.msgEffaces.length;
  assert.strictEqual(await MSG.menage(db), 4, 'les deux vidéos et leurs vignettes');
  assert.ok(STOCK.msgEffaces.slice(effAvant).some((x) => /-fr\.jpg$/.test(x)));
  const vieux = (await api('GET', { op: 'messages', avec: String(mila.id) })).d.messages.find((m) => m.id === msgL.id);
  assert.ok(vieux.texte && vieux.pieces[0].expire && !vieux.pieces[0].url && !vieux.pieces[0].telecharger, 'la vidéo n\'est plus là, le message reste');
  await ADM.agir(db, 'crea_statut', { id: samia.id, statut: 'active' });

  // 31. (18 nov.) les vidéos en anglais de Louis ne se publiaient pas : sa règle n'existait que pour le français, et la
  //     langue sans chaîne partait en silence. Chaque langue qui ne part pas dit maintenant pourquoi ; chaque langue a sa
  //     règle (tel profil, donc telle chaîne YouTube ; d'un bouton, dès qu'elle est prête, ou à l'heure de grande écoute du
  //     pays) ; une règle allumée ne publie que les vidéos montées après.
  COOKIE = coLouis;
  r = await api('POST', { op: 'cle_claude', cle: 'sk-ant-api03-louis-0123456789abcdefghijklmnopqrstuvwxyz0123456789' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  r = await api('POST', { op: 'cle_fal', cle: CLE_FAL });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  r = await api('POST', { op: 'uploadpost', cle: 'up-bonne-cle-0123456789abcdef' });
  assert.strictEqual(r.code, 200);
  r = await api('POST', { op: 'reglages', reglages: { budget_jour: 50, publication: { fr: { profil: 'studio', plateformes: ['youtube'] } } } });
  assert.strictEqual(r.d.moi.reglages.budget_jour, 50, 'plus de 20 $ par jour : le mode sans compter');
  const pret = (id, langues, extra) => db.insert('hq_crea_videos', Object.assign({
    createur_id: louisRow.id, status: 'prete', sujet: 'le ciel', titre: 'Le ciel', langue_source: 'fr', langues,
    script: { titre: 'Le ciel', description: 'Tu savais ?', hashtags: ['ciel'], accroche: 'Le ciel', beats: [{ voix: 'Une phrase.', ecran: 'Un' }, { voix: 'Deux phrases.', ecran: 'Deux' }] },
    traductions: { en: { titre: 'The sky', description: 'Did you know?', hashtags: ['sky'], accroche: 'The sky', beats: [{ voix: 'One.', ecran: 'One' }, { voix: 'Two.', ecran: 'Two' }] } },
    rendus: Object.fromEntries(langues.map((l) => [l, { etat: 'fini', fini_le: new Date().toISOString(), duree: 40, fichiers: ['video.mp4', 'vignette.jpg'] }])), plan: { style: 'clips', clips: [] }, publication: {}, critique: {}, etape: {}, idee: {}
  }, extra || {})).then((x) => x[0]);
  const vEn = await pret(null, ['fr', 'en']);
  const upAvant = UP.envois.length;
  r = await api('POST', { op: 'publier', id: vEn.id });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.ignorees.map((x) => [x.langue, /aucune chaîne choisie/.test(x.raison)]), [['en', true]], 'l\'anglais dit pourquoi il ne part pas');
  assert.deepStrictEqual(Object.keys(r.d.video.publication), ['fr'], 'le français part');
  // la règle de l'anglais : son propre profil, à l'heure de grande écoute à New York
  r = await api('POST', { op: 'reglages', reglages: { publication: { en: { profil: 'studio-en', plateformes: ['youtube', 'tiktok'], mode: 'programme' } } } });
  const regleEn = r.d.moi.reglages.publication.en;
  assert.deepStrictEqual([regleEn.profil, regleEn.mode, regleEn.heure, regleEn.fuseau], ['studio-en', 'programme', 18, 'America/New_York']);
  assert.ok(regleEn.depuis, 'la règle sait depuis quand elle publie seule');
  // une vidéo montée avant la règle ne part pas toute seule ; une vidéo montée après, si
  const vVieille = await pret(null, ['fr', 'en'], { rendus: { fr: { etat: 'fini', fini_le: '2026-01-01T00:00:00.000Z' }, en: { etat: 'fini', fini_le: '2026-01-01T00:00:00.000Z' } } });
  assert.strictEqual((await api('POST', { op: 'avancer', id: vVieille.id })).d.video.status, 'prete', 'une vieille vidéo ne part pas d\'un coup');
  await dormir(5);
  const vAuto = await pret(null, ['fr', 'en']);
  v = (await api('POST', { op: 'avancer', id: vAuto.id })).d.video;
  assert.strictEqual(v.status, 'publication', 'prête : l\'anglais se programme tout seul');
  const progT = v.publication.en.plateformes.youtube;
  assert.strictEqual(progT.etat, 'programmee'); assert.strictEqual(progT.profil, 'studio-en');
  const heureNYT = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(new Date(progT.prevu_le)));
  // (18 h, ou le créneau suivant du jour, 20 h puis 22 h, quand ce test tourne après 18 h à New York)
  assert.ok([18, 20, 22].indexOf(heureNYT) >= 0, '18 h à New York (ou le créneau suivant du jour) : ' + progT.prevu_le);
  assert.ok(new Date(progT.prevu_le).getTime() > Date.now(), 'dans le futur');
  assert.strictEqual(v.publication.en.plateformes.tiktok.etat, 'programmee');
  assert.ok(!v.publication.fr, 'le français reste au bouton');
  // deux envois du même profil ne tombent jamais ensemble
  const prisesT = {};
  const regleT = C.regleDe(C.reglagesDe(await db.one('hq_createurs', { eq: { id: louisRow.id } })), 'en');
  const tc1 = CH.creneau(regleT, prisesT), tc2 = CH.creneau(regleT, prisesT), tc3 = CH.creneau(regleT, prisesT), tc4 = CH.creneau(regleT, prisesT);
  assert.ok(tc2 - tc1 >= 100 * 60000 && tc3 - tc2 >= 100 * 60000, 'deux heures d\'écart');
  assert.ok(tc4 - tc1 >= 20 * 3600000, 'trois par jour au plus, puis le lendemain');
  // l'heure venue, l'envoi part vers SON profil, puis il est suivi jusqu'au bout
  const fAuto = await db.one('hq_crea_videos', { eq: { id: vAuto.id } });
  const passeT = JSON.parse(JSON.stringify(fAuto.publication));
  Object.keys(passeT.en.plateformes).forEach((x) => { passeT.en.plateformes[x].prevu_le = new Date(Date.now() - 1000).toISOString(); });
  await db.update('hq_crea_videos', { publication: passeT, etape: Object.assign({}, fAuto.etape, { attendre_jusqu: null }) }, { eq: { id: vAuto.id } });
  v = (await api('POST', { op: 'avancer', id: vAuto.id })).d.video;
  const envAuto = UP.envois.slice(upAvant).find((x) => x.user === 'studio-en');
  assert.ok(envAuto && envAuto.plateformes.sort().join() === 'tiktok,youtube', 'parti vers le profil de l\'anglais : ' + JSON.stringify(UP.envois.slice(upAvant)));
  assert.strictEqual(v.publication.en.plateformes.youtube.etat, 'en_cours');
  // une autre vidéo programmée, puis annulée : elle redevient prête
  await dormir(5);
  const vAnn = await pret(null, ['en']);
  v = (await api('POST', { op: 'avancer', id: vAnn.id })).d.video;
  assert.strictEqual(v.status, 'publication');
  r = await api('POST', { op: 'annuler_programmation', id: vAnn.id });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.video.status, 'prete', 'annulée : prête');
  assert.ok(!Object.keys((r.d.video.publication.en || {}).plateformes || {}).length);
  // annulée, elle ne repart pas toute seule (elle a déjà été planifiée une fois) ; « Publier » la fait partir quand même
  assert.strictEqual((await api('POST', { op: 'avancer', id: vAnn.id })).d.video.status, 'prete', 'annulée, elle ne repart pas toute seule');
  r = await api('POST', { op: 'publier', id: vAnn.id });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.status, 'publication', '« Publier » la fait partir quand même');
  await api('POST', { op: 'annuler_programmation', id: vAnn.id });
  // le pilote qui publie seul : une vidéo du pilote montée avant que l'anglais ait sa chaîne ne part pas d'un coup ;
  // montée après, elle part, même d'une règle « je publie moi-même » (comme avant)
  r = await api('POST', { op: 'reglages', reglages: { pilote: { actif: false, publier: true }, publication: { de: { profil: 'studio-en', plateformes: ['youtube'], mode: 'bouton' } } } });
  const regleDe = r.d.moi.reglages.publication.de;
  assert.ok(regleDe.le && !regleDe.depuis, 'la règle sait depuis quand ce profil sert l\'allemand');
  const vPilVieille = await pret(null, ['de'], { auto: true, rendus: { de: { etat: 'fini', fini_le: '2026-01-01T00:00:00.000Z', fichiers: ['video.mp4'] } } });
  assert.strictEqual((await api('POST', { op: 'avancer', id: vPilVieille.id })).d.video.status, 'prete', 'le pilote ne vide pas son arriéré sur une chaîne neuve');
  await dormir(5);
  const vPil = await pret(null, ['de'], { auto: true });
  v = (await api('POST', { op: 'avancer', id: vPil.id })).d.video;
  assert.strictEqual(v.status, 'publication', 'le pilote publie sa vidéo du jour');
  assert.strictEqual(v.publication.de.plateformes.youtube.etat, 'a_envoyer', 'tout de suite, comme avant');
  assert.strictEqual(C.regleDe({ publication: { fr: { profil: 'studio', plateformes: ['youtube'] } } }, 'fr').le, null, 'une règle d\'avant garde son comportement');

  // 32. une langue ajoutée à une vidéo déjà faite : Nora écrit la version, la voix et le montage de cette langue
  //     seulement ; les autres langues ne bougent pas ; la vidéo retrouve son statut (publiée reste publiée)
  const vAj = await pret(null, ['fr'], { status: 'publiee', publication: { fr: { plateformes: { youtube: { etat: 'publiee', lien: 'https://youtube.com/x' } } } } });
  const ghAvant = GH.montages.length, nAppels = CLAUDE.appels.length;
  r = await api('POST', { op: 'ajouter_langues', id: vAj.id, langues: ['es', 'fr', 'zz'] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.langues, ['es'], 'seulement les langues nouvelles et connues');
  assert.strictEqual(r.d.video.status, 'langues'); assert.deepStrictEqual(r.d.video.langues, ['fr', 'es']);
  v = await jusqua(vAj.id, 'fabrication', 6);
  assert.strictEqual(v.status, 'fabrication', JSON.stringify(v.etape));
  assert.ok(v.traductions.es && v.traductions.es.beats.length === 2, 'la version espagnole est écrite');
  assert.ok(CLAUDE.appels.slice(nAppels).some((x) => x.outil === 'adapter_script'));
  assert.deepStrictEqual(GH.montages.slice(ghAvant).map((x) => x.langue), ['es'], 'seul l\'espagnol est monté');
  assert.strictEqual(v.rendus.fr.etat, 'fini', 'le français ne bouge pas');
  const jEsp = (await appelUsine('GET', { op: 'montage', video: String(vAj.id), langue: 'es' })).d.jeton;
  u = await appelUsine('POST', { op: 'montage_fini', video: vAj.id, langue: 'es', jeton: jEsp, ok: true, duree: 40, fichiers: ['video.mp4', 'vignette.jpg'] });
  assert.strictEqual(u.d.prete, true);
  assert.strictEqual((await db.one('hq_crea_videos', { eq: { id: vAj.id } })).status, 'publiee', 'publiée, elle le reste');
  assert.strictEqual((await api('POST', { op: 'ajouter_langues', id: vAj.id, langues: ['es'] })).code, 400, 'une langue qu\'elle a déjà');
  // un clip : la même vidéo, copiée chez Supabase, avec son texte écrit dans la nouvelle langue
  const [vClipAj] = await db.insert('hq_crea_videos', { createur_id: louisRow.id, status: 'prete', sujet: 'clip', titre: 'Le renard', langue_source: 'fr', langues: ['fr'], script: { titre: 'Le renard', description: 'Lequel ?', hashtags: ['renard'] }, rendus: { fr: { etat: 'fini', duree: 12, taille: 9e6, fichiers: ['video.mp4', 'vignette.jpg'] } }, plan: { genre: 'clip', clip: { prompt: 'x' } }, traductions: {}, publication: {}, etape: {}, critique: {}, idee: {} });
  const copies0 = STOCK.copies.length;
  r = await api('POST', { op: 'ajouter_langues', id: vClipAj.id, langues: ['en', 'de'] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.video.langues, ['fr', 'en', 'de']);
  assert.strictEqual(r.d.video.traductions.en.titre, 'Title en'); assert.deepStrictEqual(r.d.video.traductions.de.hashtags, ['tagde', 'ai'], 'des hashtags propres');
  assert.strictEqual(r.d.video.rendus.de.etat, 'fini'); assert.strictEqual(r.d.video.status, 'prete');
  assert.deepStrictEqual(STOCK.copies.slice(copies0).map((x) => x.destinationKey), ['crea/' + louisRow.id + '/' + vClipAj.id + '/en/video.mp4', 'crea/' + louisRow.id + '/' + vClipAj.id + '/en/vignette.jpg', 'crea/' + louisRow.id + '/' + vClipAj.id + '/de/video.mp4', 'crea/' + louisRow.id + '/' + vClipAj.id + '/de/vignette.jpg']);
  assert.strictEqual(CH.textePublication(await db.one('hq_crea_videos', { eq: { id: vClipAj.id } }), 'en').titre_youtube, 'YT en', 'le texte publié dans la langue');

  // 33. un montage trop lourd pour le stockage est refusé tout de suite ; « Relancer le montage raté » ne refait que lui
  const vRat = await pret(null, ['fr', 'en'], { rendus: { fr: { etat: 'fini', fini_le: new Date().toISOString(), fichiers: ['video.mp4'] }, en: { etat: 'echec', essais: 2, erreur: 'envoi des fichiers : trop lourd' } } });
  const ghRat = GH.montages.length;
  r = await api('POST', { op: 'relancer_montage', id: vRat.id });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.video.status, 'fabrication');
  assert.deepStrictEqual(GH.montages.slice(ghRat).map((x) => x.langue), ['en'], 'seul l\'anglais repart');
  const jRat = (await appelUsine('GET', { op: 'montage', video: String(vRat.id), langue: 'en' })).d.jeton;
  u = await appelUsine('POST', { op: 'montage_televerser', video: vRat.id, langue: 'en', jeton: jRat, fichiers: [{ nom: 'video.mp4', taille: 53 * 1048576 }] });
  assert.strictEqual(u.code, 400); assert.ok(/trop lourd pour le stockage/.test(u.d.erreur) && /53,0 Mo/.test(u.d.erreur), u.d.erreur);
  u = await appelUsine('POST', { op: 'montage_fini', video: vRat.id, langue: 'en', jeton: jRat, ok: true, duree: 118, fichiers: ['video.mp4', 'vignette.jpg'] });
  assert.strictEqual((await db.one('hq_crea_videos', { eq: { id: vRat.id } })).status, 'prete', 'relancé, puis prêt');
  assert.strictEqual((await api('POST', { op: 'relancer_montage', id: vRat.id })).code, 400, 'plus rien à relancer');
  const UCm = require('../usine/commun');
  assert.ok(UCm.debitVideo(118) < 3000 && UCm.debitVideo(118) > 2000 && UCm.debitVideo(40) === 6000, 'le débit suit la durée : ' + UCm.debitVideo(118));
  assert.ok((UCm.debitVideo(118) + 192) * 118 / 8 * 1000 < 48 * 1048576, 'deux minutes tiennent sous 48 Mo');

  // 34. les questions de la plume avant d'écrire, ses réponses dans le script
  r = await api('POST', { op: 'questions', sujet: 'Pourquoi les chats ronronnent', modele: 'saviez' });
  assert.strictEqual(r.code, 200); assert.strictEqual(r.d.questions.length, 2, 'une question sans vrai choix est écartée');
  assert.deepStrictEqual(r.d.questions[0].choix, ['Par une question', 'Par une chute']);
  r = await api('POST', { op: 'creer', sujet: 'Pourquoi les chats ronronnent', langues: ['fr'], brief: [{ q: 'Tu veux finir comment ?', r: 'Par une chute' }, { q: '', r: 'x' }], ton: 'tendre et drôle', voix: 'Brian', musique: 'mystere', couleur: '#00ff88', relire: false, publier: false, consigne: 'Commence par un bruit de ronron' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const vQuest = r.d.video;
  assert.deepStrictEqual(vQuest.idee.brief, [{ q: 'Tu veux finir comment ?', r: 'Par une chute' }], 'ses réponses, sans les vides');
  assert.deepStrictEqual([vQuest.plan.ton, vQuest.plan.voix_choisie, vQuest.plan.musique_choisie, vQuest.plan.couleur_choisie, vQuest.plan.relire, vQuest.plan.publier], ['tendre et drôle', 'Brian', 'mystere', '#00FF88', false, false]);
  const nQuest = CLAUDE.appels.length;
  v = await jusqua(vQuest.id, ['langues', 'realisation', 'fabrication', 'relecture'], 4);
  const ecrQ = CLAUDE.appels.slice(nQuest).find((x) => x.outil === 'ecrire_script');
  assert.ok(/SES RÉPONSES À TES QUESTIONS[^]*Par une chute/.test(ecrQ.prompt) && /Commence par un bruit de ronron/.test(ecrQ.prompt), 'ses réponses et sa consigne arrivent chez la plume');
  assert.ok(/tendre et drôle/.test(ecrQ.system), 'le ton de cette vidéo passeT avant celui de la chaîne');
  assert.notStrictEqual(v.status, 'relecture', 'lancée « sans relecture » : la suite s\'enchaîne');
  await api('POST', { op: 'reglages', reglages: { questions: 'non' } });
  const nQuestc2 = CLAUDE.appels.length;
  r = await api('POST', { op: 'questions', sujet: 'x y z' });
  assert.deepStrictEqual(r.d.questions, []); assert.strictEqual(CLAUDE.appels.length, nQuestc2, 'questions coupées : aucun appel');

  // 35. ses personnages : une photo (JPEG, droit dans le stockage), son accord, le portrait écrit par l'équipe en lisant la
  //     photo ; ils jouent dans les images IA (Nano Banana, avec leur photo) et deviennent les éléments d'un clip
  r = await api('POST', { op: 'perso_photo_envoi', type: 'image/png', taille: 1e5 });
  assert.strictEqual(r.code, 400, 'du JPEG seulement');
  r = await api('POST', { op: 'perso_photo_envoi', type: 'image/jpeg', taille: 2e5 });
  assert.strictEqual(r.code, 200); const cheminPerso = r.d.chemin;
  assert.ok(new RegExp('^crea/' + louisRow.id + '/persos/[a-f0-9]{16}\\.jpg$').test(cheminPerso), cheminPerso);
  r = await api('POST', { op: 'perso_enregistrer', nom: 'Lila', genre: 'mascotte', description: 'une renarde rousse en ciré jaune', photos: [cheminPerso], consentement: true });
  assert.strictEqual(r.code, 400, 'une photo pas arrivée');
  STOCK.arrives.add(cheminPerso);
  r = await api('POST', { op: 'perso_enregistrer', nom: 'Lila', genre: 'mascotte', description: 'une renarde rousse en ciré jaune', photos: [cheminPerso] });
  assert.strictEqual(r.code, 400, 'sans son accord, pas de photo');
  r = await api('POST', { op: 'perso_enregistrer', nom: 'Lila', genre: 'mascotte', description: 'une renarde rousse en ciré jaune', photos: [cheminPerso, 'crea/999/persos/0123456789abcdef.jpg'], consentement: true });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const lilaP = r.d.personnage;
  assert.deepStrictEqual([lilaP.nom, lilaP.nom_en, lilaP.photos], ['Lila', 'Lila the red fox', 1], 'le portrait, une photo (pas celle d\'un autre compte)');
  assert.ok(/yellow raincoat/.test(lilaP.description_en));
  assert.ok(!JSON.stringify(r.d).includes('/persos/') || /token/.test(JSON.stringify(r.d.personnages)), 'jamais un chemin, des liens signés');
  assert.ok(!JSON.stringify(r.d.moi).includes('persos/'), 'pas de chemin dans ses réglages');
  const portraitP = CLAUDE.portraits[CLAUDE.portraits.length - 1];
  assert.strictEqual(portraitP[0].type, 'image'); assert.ok(/\/object\/sign\/studio\/crea\/\d+\/persos\//.test(portraitP[0].source.url), 'Claude lit la photo par un lien signé');
  r = await api('GET', { op: 'personnages' });
  assert.ok(r.d.personnages[0].photos[0].url, 'la photo, en lien signé');
  // une vidéo en images IA avec Lila : la plume la fait jouer, la scène où elle joue part avec sa photo
  await api('POST', { op: 'reglages', reglages: { questions: 'oui', pilote: { actif: false } } });
  r = await api('POST', { op: 'creer', sujet: 'Lila découvre la neige', langues: ['fr'], style: 'ia', ia: { style: '3d', mouvement: 'zoom', modele: 'pro', images: 'turbo' }, personnages: [lilaP.id, 'inconnu'] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.deepStrictEqual(r.d.video.plan.personnages, [lilaP.id], 'seulement ses personnages');
  const nPerso = CLAUDE.appels.length;
  v = await jusqua(r.d.video.id, 'relecture', 5);
  assert.strictEqual(v.status, 'relecture');
  assert.ok(/SES PERSONNAGES DANS CETTE VIDÉO[^]*Lila the red fox/.test(CLAUDE.appels.slice(nPerso).find((x) => x.outil === 'ecrire_script').prompt), 'la plume connaît Lila');
  const beatsPerso = v.script.beats.map((x, i) => (i === 0 ? Object.assign({}, x, { visuel: Object.assign({}, x.visuel, { prompt: 'Lila the red fox catches her first snowflake on her nose, close-up, soft morning light' }) }) : x));
  await api('POST', { op: 'modifier', id: v.id, script: { beats: beatsPerso } });
  const falPerso = FALM.envois.length;
  await api('POST', { op: 'valider', id: v.id });
  v = await jusqua(v.id, 'fabrication', 8);
  const envPerso = FALM.envois.slice(falPerso);
  const avecPhotoP = envPerso.filter((x) => x.modele === 'google/nano-banana-2.1/edit');
  assert.strictEqual(avecPhotoP.length, 1, 'la scène où Lila joue : Nano Banana avec sa photo');
  assert.ok(/\/object\/sign\/studio\/crea\/\d+\/persos\//.test(avecPhotoP[0].corps.image_urls[0]) && /Reference image 1 shows Lila the red fox/.test(avecPhotoP[0].corps.prompt), 'sa photo et la consigne de la garder');
  assert.strictEqual(avecPhotoP[0].corps.aspect_ratio, '9:16');
  assert.ok(envPerso.filter((x) => x.modele === 'fal-ai/flux-2/turbo').length >= 8, 'les autres scènes : FLUX.2 Turbo');
  // un clip avec Lila : elle devient l'élément A, sa photo sert de référence (rien à payer pour elle)
  const falClipP = FALM.envois.length;
  r = await api('POST', { op: 'creer', genre: 'clip', prompt: 'Two knights in Monaco, cinematic. Shot 1 (3s): arrival. Shot 2 (3s): stepping out.', qualite: 'rapide', valider: true, musique: { source: 'aucune' }, personnages: [lilaP.id] });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  v = await jusqua(r.d.video.id, 'relecture', 10);
  const elAT = v.plan.clip.storyboard.elements.find((x) => x.id === 'A');
  assert.deepStrictEqual([elAT.nom, elAT.nom_en], ['Lila', 'Lila the red fox'], 'Lila est l\'élément A');
  const envClipP = FALM.envois.slice(falClipP);
  assert.ok(!envClipP.some((x) => /Character reference image of Lila/.test((x.corps || {}).prompt || '')), 'aucune référence fabriquée pour elle');
  assert.ok(envClipP.some((x) => (x.corps.image_urls || []).some((u2) => /\/persos\//.test(u2))), 'ses plans partent avec sa photo');
  const refATuto = v.plan.clip.gen.refs.find((x) => x && x.id === 'A');
  assert.ok(refATuto && refATuto.etat === 'fini' && refATuto.photo && /\/persos\//.test(refATuto.url), 'la page montre sa photo comme référence');
  assert.strictEqual((await api('POST', { op: 'clip_reference', id: v.id, element: 'A', consigne: 'x' })).code, 400, 'sa photo ne se refait pas');
  // un héros inventé, sans photo : son portrait créé par l'IA sur sa clé fal (dans le style choisi, jamais une personne
  // réelle), rangé comme ses photos, devient sa référence ; payé sur son budget du jour
  r = await api('POST', { op: 'perso_enregistrer', nom: 'Masque', genre: 'personnage', description: 'un super-héros masqué, collégien dans la vraie vie, cape bleu nuit' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const masque = r.d.personnage;
  assert.strictEqual(masque.photos, 0);
  const nDirP = FALM.directes.length, depP = STOCK.deposes.length, medP = FALM.medias.length;
  const jourAvantP = C.depense(await db.one('hq_createurs', { eq: { id: louisRow.id } })).jour;
  r = await api('POST', { op: 'perso_portrait', id: masque.id, style: 'anime' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.strictEqual(r.d.personnage.photos, 1, 'son portrait devient sa photo');
  const demP = FALM.directes[nDirP];
  assert.strictEqual(demP.modele, 'google/nano-banana-2.1', 'Nano Banana 2.1');
  assert.ok(/anime illustration/.test(demP.corps.prompt) && /does not resemble any real person/.test(demP.corps.prompt) && /No text/.test(demP.corps.prompt), demP.corps.prompt);
  assert.strictEqual(demP.corps.aspect_ratio, '3:4', 'en pied');
  assert.strictEqual(STOCK.deposes.length, depP + 1, 'rangé dans son stockage');
  assert.ok(new RegExp('^crea/' + louisRow.id + '/persos/[a-f0-9]{16}\\.jpg$').test(STOCK.deposes[depP].chemin), STOCK.deposes[depP].chemin);
  assert.strictEqual(STOCK.deposes[depP].type, 'image/jpeg');
  assert.ok(FALM.medias.length === medP + 1 && !FALM.medias[medP].cle, 'téléchargé chez fal, sans la clé');
  const jourApresP = C.depense(await db.one('hq_createurs', { eq: { id: louisRow.id } })).jour;
  assert.ok(Math.abs(jourApresP - jourAvantP - FAL.prixImageClip('1K')) < 0.0001, 'payé sur son budget du jour : ' + (jourApresP - jourAvantP));
  r = await api('GET', { op: 'personnages' });
  assert.ok((r.d.personnages.find((x) => x.id === masque.id).photos[0] || {}).url, 'son portrait, en lien signé');
  assert.strictEqual((await api('POST', { op: 'perso_portrait', id: 'inconnu' })).code, 404);
  await api('POST', { op: 'perso_supprimer', id: masque.id });

  // 36. parler à son équipe : elle demande, l'équipe agit ; ce qui coûte des dollars attend son « oui » ; ce que
  //     l'équipe retient d'elle part dans toutes les écritures ; son budget ne se change jamais par la conversation
  r = await api('POST', { op: 'discuter', texte: 'Salut, tu peux m\'aider ?' });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  assert.strictEqual(r.d.messages.length, 2); assert.strictEqual(r.d.messages[1].questions[0].choix.length, 2, 'une question, avec ses réponses toutes prêtes');
  const vDisc = await pret(null, ['fr']);
  r = await api('POST', { op: 'discuter', texte: 'Est-ce que tu peux ajouter l\'espagnol à ma vidéo ' + vDisc.id + ' ?', video: vDisc.id });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d));
  const repD = r.d.messages[1];
  assert.strictEqual(repD.qui, 'traduction'); assert.strictEqual(repD.resultats[0].ok, true, JSON.stringify(repD.resultats));
  assert.strictEqual((await db.one('hq_crea_videos', { eq: { id: vDisc.id } })).status, 'langues', 'l\'espagnol est lancé');
  const dscT = CLAUDE.discussions[CLAUDE.discussions.length - 1];
  assert.ok(/"video_ouverte":\{"n":/.test(dscT.prompt) && /LA CONVERSATION JUSQU/.test(dscT.prompt), 'l\'équipe voit son studio, la vidéo ouverte et la conversation');
  r = await api('POST', { op: 'discuter', texte: 'Fais-moi un clip de Lila à Tokyo' });
  const repClip = r.d.messages[1];
  assert.strictEqual(repClip.resultats[0].attente, true, 'un clip attend son oui'); assert.ok(/environ \d+,\d+ \$/.test(repClip.resultats[0].texte), repClip.resultats[0].texte);
  const nbVid = (await db.select('hq_crea_videos', { eq: { createur_id: louisRow.id } })).length;
  r = await api('POST', { op: 'discussion_confirmer', message: repClip.id, action: 0 });
  assert.strictEqual(r.code, 200, JSON.stringify(r.d)); assert.strictEqual(r.d.resultat.ok, true, JSON.stringify(r.d.resultat));
  assert.strictEqual((await db.select('hq_crea_videos', { eq: { createur_id: louisRow.id } })).length, nbVid + 1, 'le clip est lancé');
  assert.strictEqual((await api('POST', { op: 'discussion_confirmer', message: repClip.id, action: 0 })).code, 404, 'une seule fois');
  const budgetAvant = (await db.one('hq_createurs', { eq: { id: louisRow.id } })).reglages.budget_jour;
  r = await api('POST', { op: 'discuter', texte: 'retiens que j\'aime les chutes absurdes et monte mon budget' });
  const fRet = await db.one('hq_createurs', { eq: { id: louisRow.id } });
  assert.strictEqual(fRet.reglages.budget_jour, budgetAvant, 'le budget ne change jamais par la conversation');
  assert.strictEqual(fRet.reglages.chaine.ton, 'absurde et tendre'); assert.strictEqual(fRet.reglages.memoire[0], 'Elle adore les chutes absurdes');
  assert.ok(/Toujours une chute absurde/.test(fRet.equipe.plume.consignes), 'la consigne donnée à la plume');
  assert.ok(r.d.moi.reglages.memoire.length >= 1, 'la page le voit');
  r = await api('POST', { op: 'discuter', texte: 'Et maintenant ?' });
  assert.ok(/CE QUE L'ÉQUIPE A RETENU D'ELLE[^]*chutes absurdes/.test(CLAUDE.discussions[CLAUDE.discussions.length - 1].system), 'ce qu\'elle a dit est retenu pour la suite');
  r = await api('GET', { op: 'discussion' });
  assert.ok(r.d.messages.length >= 10 && r.d.messages.every((m) => m.auteur === 'moi' || m.auteur === 'equipe'), 'la conversation est gardée');
  // une autre créatrice ne voit rien de sa conversation
  assert.strictEqual((await api('GET', { op: 'discussion' }, { cookie: coMila, garder: false })).d.messages.length, 0);
  COOKIE = coMila;

  console.log('Studio des créatrices : tout passe (' + CLAUDE.appels.length + ' appels Claude simulés, ' + GH.montages.length + ' montages, ' + UP.envois.length + ' publication, ' + FALM.envois.length + ' demandes à fal, phrases dites : ' + FALM.voix.length + ', images créées : ' + FALM.directes.length + ', clips tournés : 3).');
})().catch((e) => { console.error(e); process.exit(1); });
