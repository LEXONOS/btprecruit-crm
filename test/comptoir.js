// Le Comptoir sans réseau : les prix et les lots, les dates de livraison, les palettes lisibles, la vitrine (pages,
// données, échappement), puis une boutique entière : Louis colle un lien, l'équipe (Claude simulé) lit le produit, fixe
// l'offre, trouve la marque, écrit, relit ; Théo publie (Vercel simulé) ; Louis retouche, ouvre les ventes ; un client
// commande (Stripe simulé), revient sur la page merci, suit sa commande, écrit au service client. Et les portes : une
// autre origine, un autre compte, le passage régulier, les essais en rafale.
// Lance : node test/comptoir.js
'use strict';
process.env.HQ_LOCAL = '1';
process.env.CRON_SECRET = 'cron-secret-de-test-assez-long-pour-servir-de-cle-0123456789';
process.env.HQ_VERCEL_TOKEN = 'vercel-test';
process.env.HQ_MAIL_USER = 'boutiques@novalem.test';
process.env.HQ_MAIL_PASS = 'x';
process.env.VERCEL_PROJECT_PRODUCTION_URL = 'tour.test';
delete process.env.HQ_SUPABASE_KEY; delete process.env.HQ_STUDIO_CLE; delete process.env.HQ_STRIPE_KEY; delete process.env.HQ_COMPTOIR_DOMAINE;

const assert = require('assert');
const crypto = require('crypto');
const DB = require('../lib/db');
const db = DB.memory();
DB.forcer(db);
const A = require('../lib/acces');
A.rythme(0);
const SEC = require('../lib/createurs/secret');
const CL = require('../lib/createurs/claude');
const K = require('../lib/comptoir');
const DA = require('../lib/comptoir/directions');
const VT = require('../lib/comptoir/vitrine');
const L = require('../lib/comptoir/vitrine/legal');
const IM = require('../lib/comptoir/images');
const P = require('../lib/comptoir/paiement');
const PUB = require('../lib/comptoir/publication');
const CH = require('../lib/comptoir/chaine');
const AG = require('../lib/comptoir/agents');
const V = require('../lib/sites/vercel');
const M = require('../lib/mail');
const W = require('../lib/web');
const comptoir = require('../api/comptoir');
const FAL = require('../lib/createurs/fal');
const CJ = require('../lib/comptoir/cj');
const E = require('../lib/comptoir/economie');
const SEOM = require('../lib/comptoir/equipe/seo');
const CRO = require('../lib/comptoir/equipe/croissance');
const DAm = require('../lib/comptoir/directions');
E.forcerChange({ USD: 0.9, CNY: 0.125, source: 'test' });

let OK = 0;
function vrai(c, m) { assert.ok(c, m); OK++; }
function egal(a, b, m) { assert.deepStrictEqual(a, b, m); OK++; }

/* ── les services simulés ── */
// le stockage des photos
const STOCK = new Map();
IM.forcer({ deposer: async (c, buf) => { STOCK.set(c, buf); }, lire: async (c) => { if (!STOCK.has(c)) throw new Error('stockage : lecture 404'); return STOCK.get(c); }, supprimer: async (x) => x.forEach((c) => STOCK.delete(c)) });
// une fausse image PNG de la taille voulue (l'en-tête suffit : rien ne la décode)
function png(w, h, graine) {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0); ihdr.write('IHDR', 4); ihdr.writeUInt32BE(w, 8); ihdr.writeUInt32BE(h, 12); ihdr[16] = 8; ihdr[17] = 6;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ihdr, crypto.createHash('sha256').update(String(graine)).digest()]);
}
// la page du produit et ses photos
const PAGE = '<!doctype html><html><head><title>Clip reading lamp rechargeable</title><meta property="og:image" content="https://ae01.alicdn.com/kf/S1.jpg_640x640.jpg">' +
  '<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"Clip-on Reading Lamp, 3 colors","description":"Rechargeable LED book light with clip, 40h battery, USB-C.","image":["https://ae01.alicdn.com/kf/S2.jpg","https://ae01.alicdn.com/kf/S3.png"],"offers":{"@type":"Offer","price":"6.40","priceCurrency":"EUR"}}</script></head>' +
  '<body><h1>Clip reading lamp</h1>' + '<p>Battery 40h, 3 color temperatures, 4cm clip opening, weight 86 g.</p>'.repeat(12) + '<img src="https://ae01.alicdn.com/kf/S4.jpg" alt=""><img src="/logo.gif"></body></html>';
const IMAGES = { 'https://ae01.alicdn.com/kf/S1.jpg': png(1000, 1000, 1), 'https://ae01.alicdn.com/kf/S2.jpg': png(1200, 1200, 2), 'https://ae01.alicdn.com/kf/S3.png': png(1600, 1200, 3), 'https://ae01.alicdn.com/kf/S4.jpg': png(200, 200, 4) };
const CONCURRENT = (nom, prix, note, avis) => '<!doctype html><html><head><title>' + nom + '</title><meta name="description" content="La lampe de ' + nom + '"><script type="application/ld+json">{"@type":"Product","name":"' + nom + '","offers":{"@type":"Offer","price":"' + prix + '","priceCurrency":"EUR"},"aggregateRating":{"ratingValue":"' + note + '","reviewCount":"' + avis + '"}}</script></head><body><p>' + 'Livraison offerte en 48h. Retours gratuits sous 30 jours. Garantie 2 ans. '.repeat(4) + '</p></body></html>';
const PAGES_WEB = {
  'https://www.liseuse-lumiere.fr/lampe-pince': CONCURRENT('Liseuse Lumière', '39.90', '4.6', '812'),
  'https://www.lumicraft.fr/produit/lampe': CONCURRENT('Lumicraft', '24.90', '4.1', '96'),
  'https://www.amazon.fr/dp/B0TESTLAMP': CONCURRENT('Lampe à pince Amazon', '15.99', '4.3', '5120')
};
W.telecharger = async (url) => (/aliexpress/.test(url) ? { html: PAGE, statut: 200, url } : PAGES_WEB[url] ? { html: PAGES_WEB[url], statut: 200, url } : { erreur: 'injoignable' });
W.telechargerImage = async (url) => { const k = url.replace(/_\d+x\d+\.jpg$/, ''); return IMAGES[k] ? { data: IMAGES[k], url } : { erreur: 'HTTP 404' }; };

// Claude : chaque agent rend son outil (en flux, comme la vraie API)
const CLAUDE = { appels: [], bloque: false, panne: 0 };
function enFlux(d) {
  const ev = [{ type: 'message_start', message: { id: 'msg', type: 'message', role: 'assistant', model: d.model, content: [], stop_reason: null, usage: { input_tokens: 1200, output_tokens: 1 } } }];
  d.content.forEach((b, i) => {
    ev.push({ type: 'content_block_start', index: i, content_block: { type: 'tool_use', id: 'tu_' + i, name: b.name, input: {} } });
    const j = JSON.stringify(b.input);
    for (let k = 0; k < j.length; k += 41) ev.push({ type: 'content_block_delta', index: i, delta: { type: 'input_json_delta', partial_json: j.slice(k, k + 41) } });
    ev.push({ type: 'content_block_stop', index: i });
  });
  ev.push({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 900 } });
  ev.push({ type: 'message_stop' });
  const octets = new TextEncoder().encode(ev.map((e) => 'event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n').join(''));
  let pos = 0;
  return { ok: true, status: 200, body: new ReadableStream({ pull(c) { if (pos >= octets.length) { c.close(); return; } c.enqueue(octets.slice(pos, pos + 97)); pos += 97; } }) };
}
const repJson = (code, d) => ({ ok: code < 300, status: code, json: async () => d, text: async () => JSON.stringify(d) });
const TEXTES = {
  titre_produit: 'Lumo, la lampe de lecture à pince', nom_court: 'lampe', surtitre: 'Lampe de lecture', accroche: 'Une lumière chaude posée sur votre page. Votre voisin dort, vous lisez.',
  puces: ['40 heures de lecture par charge', 'Lumière chaude, sans éblouir', 'Se pince partout'], description: 'Lumo se pince en deux secondes sur une tête de lit ou un livre.\n\nTrois teintes, une batterie qui tient des semaines.',
  hero: { surtitre: 'Lampe de lecture', titre: 'Lisez tard sans réveiller personne', texte: 'Une lumière qui reste sur la page.' },
  benefices: { etiquette: 'Pourquoi Lumo', titre: 'Pensée pour la lecture du soir', texte: 'Tout ce qui compte quand on lit dans le noir.', items: [{ icone: 'lune', titre: 'Une lumière sur la page', texte: 'La chambre reste dans le noir.' }, { icone: 'batterie', titre: '40 heures d\'autonomie', texte: 'Une charge de deux heures en USB-C.' }, { icone: 'main', titre: 'Une pince qui tient partout', texte: '4 cm d\'ouverture, des patins qui ne marquent pas.' }] },
  details: [{ titre: 'Une lumière qui ne fatigue pas', texte: 'Des LED diffusées, sans scintillement. De la veilleuse au plein éclairage.' }, { titre: 'Pincée en deux secondes', texte: 'Le col flexible s\'oriente et reste en place.' }],
  comparaison: { etiquette: 'Avant, après', titre: 'Lire le soir, avant et après', titre_sans: 'Sans Lumo', titre_avec: 'Avec Lumo', sans: ['Le plafonnier réveille la chambre', 'Le téléphone à bout de bras'], avec: ['Une lumière posée sur la page', 'Les mains libres'] },
  etapes: { etiquette: 'Mode d\'emploi', titre: 'Prête en trente secondes', items: [{ titre: 'Pincez', texte: 'Sur la tête de lit ou le livre.' }, { titre: 'Orientez', texte: 'Le col garde la position.' }, { titre: 'Lisez', texte: 'Un appui pour allumer.' }] },
  manifeste: 'Le soir, la lumière devrait éclairer votre livre. Pas toute la pièce.',
  faq: [{ q: 'Est-ce qu\'elle tient sur un livre de poche ?', r: 'Oui, la pince s\'ouvre jusqu\'à 4 cm.' }, { q: 'Quand vais-je recevoir ma commande ?', r: 'Sous dix jours.' }, { q: 'Est-ce qu\'elle chauffe ?', r: 'Non, ses LED restent tièdes.' }],
  garantie: { titre: 'Pour changer d\'avis', texte: 'Renvoyez-la, nous vous remboursons.' }, cta_final: { titre: 'Votre prochaine nuit de lecture', texte: 'Lumo arrive chez vous chargée.' },
  seo: { titre: 'Lumo, lampe de lecture à pince rechargeable', description: 'Lampe de lecture à pince : lumière chaude, 40 h d\'autonomie.' }
};
function sortieDe(outil, prompt) {
  if (outil === 'fiche_produit') return { nom_generique: 'Lampe de lecture à pince rechargeable', nom_court: 'lampe', categorie: 'maison', resume: 'Une lampe LED à pince, rechargeable en USB-C.', caracteristiques: [{ nom: 'Autonomie', valeur: '40 h' }, { nom: 'Poids', valeur: '86 g' }], usages: ['Lire au lit'], problemes: ['Le plafonnier réveille'], public: 'Les lecteurs du soir.', variantes: [{ option: 'Couleur', valeurs: [{ nom: 'Noir', couleur: '#1c1c1e', image: 0 }, { nom: 'Crème', couleur: '#e8e4dc', image: 1 }] }], prix_source: { montant: 6.4, devise: 'EUR' }, cout_estime_eur: 6.4, livraison: { depuis: 'chine', delai_min: 8, delai_max: 15 }, images: [{ index: 0, garder: true, role: 'produit', fond_blanc: true, texte_incruste: false, qualite: 4, alt: 'La lampe noire' }, { index: 1, garder: true, role: 'produit', fond_blanc: true, texte_incruste: false, qualite: 5, alt: 'La lampe crème' }, { index: 2, garder: false, role: 'ecarte', texte_incruste: true, qualite: 2 }], points_vigilance: ['Batterie lithium : marquage CE à vérifier'], manques: ['Une photo d\'ambiance'], verdict: { vendable: !CLAUDE.contrefacon, raison: CLAUDE.contrefacon ? 'réplique d\'une marque' : 'produit générique' } };
  if (outil === 'offre') return { public_cible: 'Les lecteurs du soir', angle: 'Lire sans réveiller', promesse: 'Une lumière sur la page, pas dans la chambre.', objections: [{ objection: 'Ça tient ?', reponse: 'Pince de 4 cm.' }], prix: 29.43, justification_prix: '4,6 fois le coût.', lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }], livraison: { gratuite: true, delai_min: 8, delai_max: 15 }, retours_jours: 30, idees_contenu: ['Le geste de la pince', 'Le voisin qui dort', 'La batterie en accéléré'] };
  if (outil === 'marque_da') return { noms: [{ nom: 'Lumo', raison: 'lumière' }, { nom: 'Liseo', raison: 'lire' }, { nom: 'Nuitée', raison: 'la nuit' }], nom: 'Lumo', slogan: 'La lumière qui lit avec vous', ton: 'Calme et précis.', direction: 'atelier', accent: '#C2410C', hero: 'galerie', raison: 'Un objet de chevet chaleureux.' };
  if (outil === 'textes') return JSON.parse(JSON.stringify(TEXTES));
  if (outil === 'fournisseurs') return { offres: [{ fournisseur: 'Shenzhen Light Store', plateforme: 'aliexpress', url: 'https://fr.aliexpress.com/item/1005002.html', prix_unitaire: 5.2, devise: 'USD', port_fr: 2.1, delai_min: 9, delai_max: 16, entrepot: 'chine', moq: 1, note: 4.8, ventes: 5000 }, { fournisseur: 'Vendeur douteux', plateforme: 'temu', url: 'javascript:alert(1)', prix_unitaire: 1, devise: 'EUR' }, { fournisseur: 'Grossiste UE', plateforme: 'europe', url: 'https://www.grossiste-ue.test/lampe', prix_unitaire: 9.5, devise: 'EUR', port_fr: 4.9, delai_min: 2, delai_max: 4, entrepot: 'ue', moq: 10, note: -1, ventes: -1 }], mots_cles_en: 'clip book light rechargeable', recommandation: 'Prendre l\'entrepôt européen de CJ : livraison rapide, sans douane.', negociation: ['Prix par 50 pièces', 'Emballage neutre'], echantillon: 'Commande un échantillon avant de lancer la pub.', qualite: ['Marquage CE de la batterie'], sources: [{ titre: 'AliExpress', url: 'https://fr.aliexpress.com/item/1005002.html' }] };
  if (outil === 'etude_marche') return { synthese: 'La lecture au lit reste forte. Les lampes à pince se vendent toute l\'année, avec un pic en fin d\'année.', chiffres: [{ libelle: 'Lecteurs réguliers en France', valeur: '28 millions', source: 'https://www.cnl.org/etude', estimation: false }], demande: { niveau: 'forte', tendance: 'hausse', saisonnalite: 'Pic de novembre à janvier', mois_forts: [11, 12, 1], signaux: ['Vidéos #booktok'] }, niches: [{ nom: 'Lecteurs du soir en couple', client: 'Ceux qui lisent au lit à côté de quelqu\'un qui dort', besoin: 'Lire sans réveiller', taille: 'large', concurrence: 3, prix_accepte_min: 25, prix_accepte_max: 40, canal: 'tiktok', pourquoi: 'Douleur forte et visible.', score: 9 }, { nom: 'Étudiants', client: 'Révisions tard', taille: 'moyenne', concurrence: 4, canal: 'meta', pourquoi: 'Budget serré.', score: 5 }], niche_recommandee: 'Lecteurs du soir en couple', raison_niche: 'La douleur est la plus forte et la plus filmable.', prix_marche: { bas: 15, median: 27, haut: 45, observations: 'Amazon tire les prix vers le bas.' }, canaux: [{ canal: 'tiktok', pertinence: 5, pourquoi: '#booktok' }, { canal: 'canal_invente', pertinence: 5 }], tendances: ['Booktok'], risques: ['Amazon'], opportunites: ['Cadeaux de Noël'], verdict: { note: 7.5, go: true, raison: 'Marché vivant, niche claire.' }, sources: [{ titre: 'CNL', url: 'https://www.cnl.org/etude' }, { titre: 'faux', url: 'http://non-https.test' }] };
  if (outil === 'veille') return { concurrents: [{ nom: 'Liseuse Lumière', url: 'https://www.liseuse-lumiere.fr/lampe-pince', type: 'marque' }, { nom: 'Lumicraft', url: 'https://www.lumicraft.fr/produit/lampe', type: 'dropshipping' }, { nom: 'Amazon', url: 'https://www.amazon.fr/dp/B0TESTLAMP', type: 'marketplace' }, { nom: 'Interne', url: 'https://127.0.0.1/admin', type: 'autre' }], requetes: ['lampe lecture pince'] };
  if (outil === 'analyse_concurrence') return { tableau: [{ nom: 'Liseuse Lumière', promesse: 'La lampe des lecteurs', forces: ['Avis nombreux'], faiblesses: ['Chère'], note: 7 }], axe: { nom: 'Émotion', bas: 'fonctionnel', haut: 'émotionnel' }, positions: [{ nom: 'Liseuse Lumière', y: 6 }, { nom: 'Lumicraft', y: 3 }, { nom: 'Amazon', y: 1 }], nous: { y: 8.5, lecture: 'Seuls sur l\'émotion à prix moyen.' }, failles: ['Personne ne parle du partenaire qui dort'], angle_differenciant: 'Lire sans réveiller l\'autre', prix_conseille: { min: 27.9, max: 34.9, raison: 'Entre Amazon et la marque.' }, a_reprendre: ['Retours gratuits'], a_eviter: ['Promesses de santé'], menaces: ['Amazon'] };
  if (outil === 'voix_client') return { personas: [{ nom: 'Claire, la lectrice du soir', age: '34 ans', situation: 'En couple, lit 30 minutes par soir', declencheur: 'Son conjoint se plaint de la lumière', frein: 'Peur d\'un gadget fragile', ou: '#booktok', phrase_type: 'Je veux finir mon chapitre sans le réveiller.' }], douleurs: [{ texte: 'La lampe de chevet réveille l\'autre', intensite: 5 }, { texte: 'Le téléphone fatigue les yeux', intensite: 3 }], desirs: ['Lire tard tranquille'], objections: [{ objection: 'Ça tient ?', reponse: 'Pince de 4 cm.' }], plaintes_concurrents: ['La pince casse'], questions: ['Est-ce que la lumière gêne le voisin ?'], vocabulaire: ['lire au lit', 'liseuse', 'lumière douce'], moments: ['Noël'] };
  if (outil === 'plateforme') return { niche: { nom: 'Les lecteurs du soir', client: 'Ceux qui lisent au lit à côté de quelqu\'un qui dort', ennemi: 'La lumière qui réveille', territoire: 'La chambre, le soir' }, mission: 'Rendre la lecture du soir possible pour tous.', vision: 'Chaque chambre a sa lumière de lecture.', promesse: 'Une lumière sur la page, pas dans la chambre.', positionnement: { pour: 'les lecteurs du soir', qui: 'veulent lire sans déranger', categorie: 'une lampe de lecture à pince', benefice: 'éclaire la page seule', contrairement_a: 'la lampe de chevet', preuve: 'faisceau orienté, 3 teintes' }, valeurs: [{ nom: 'Calme', sens: 'Pas de bruit, pas d\'éblouissement', jamais: 'Crier dans nos pubs' }], archetype: 'soignant', archetype_raison: 'Elle prend soin du sommeil de l\'autre.', personnalite: ['calme', 'précise', 'chaleureuse'], pas_nous: ['tapageuse'], piliers: [{ titre: 'Lire sans réveiller', preuve: 'Faisceau orienté' }], manifeste: 'Le soir appartient aux lecteurs.', raisons_de_croire: ['40 h d\'autonomie'] };
  if (outil === 'naming') return { candidats: [{ nom: 'Lumina', type: 'evocateur', raison: 'lumière', conflit: true, risques: 'Marque de luminaires existante', score: 9 }, { nom: 'Lumo', type: 'invente', raison: 'lumière, court', conflit: false, score: 9 }, { nom: 'Liseo', type: 'evocateur', raison: 'lire', score: 8 }, { nom: 'Lumo', type: 'invente', raison: 'doublon', score: 1 }], slogan: 'La lumière qui lit avec vous', slogans_alternatifs: ['Lisez, il dort'], ton: { description: 'Calme et précis.', on_dit: ['Une lumière sur la page.'], on_ne_dit_pas: ['Révolutionnaire !'] }, lexique: { mots_marque: ['page', 'soir'], mots_bannis: ['révolutionnaire'] }, conflits: [{ nom: 'Lumina', constat: 'Luminaires', url: 'https://lumina.test' }] };
  if (outil === 'charte') return { direction: 'atelier', accent: '#C2410C', raison: 'Un objet de chevet chaleureux.', palette: [{ role: 'principale', nom: 'Encre du soir', hex: '#241F1A', usage: 'textes' }, { role: 'accent', nom: 'Braise', hex: '#C2410C', usage: 'boutons' }, { role: 'fond', nom: 'Papier', hex: '#F6F1E8', usage: 'fond' }, { role: 'neutre', nom: 'faux', hex: 'rouge', usage: 'x' }], typo_titres: 'youngserif', typo_texte: 'albert', typo_logo: 'fraunces', logo_poids: 640, logo_casse: 'normale', logo_espacement: -0.01, hero: 'immersif', photo: { lumiere: 'Lumière chaude de fin de soirée', decors: ['Chambre', 'Livre ouvert'], cadrages: ['Plongée sur la page'], a_eviter: ['Studio blanc'] }, iconographie: 'Traits fins', regles: { faire: ['Beaucoup d\'air'], ne_pas_faire: ['Fonds criards'] } };
  if (outil === 'logos') return { pistes: [{ nom: 'La goutte de lumière', idee: 'Une goutte qui éclaire une page', forme: 'symbole', symbole_prompt: 'a drop of light over an open book', couleur: 'accent', pourquoi: 'La lumière qui tombe sur la page.' }, { nom: 'Le L', idee: 'Un L en faisceau', forme: 'monogramme', symbole_prompt: 'letter L as a light beam', couleur: 'les_deux', pourquoi: 'Simple.' }, { nom: 'Le nom seul', idee: 'Le nom dessiné', forme: 'mot_seul', symbole_prompt: '', couleur: 'encre', pourquoi: 'Le plus sûr.' }] };
  if (outil === 'rendus') return { scenes: [{ titre: 'Le lit le soir', prompt: 'A woman reading in bed at night, the clip lamp on the book, partner sleeping', format: '16:9', usage: 'ouverture', alt: 'La lampe pincée sur un livre, la nuit' }, { titre: 'La table de chevet', prompt: 'Bedside table', format: '4:5', usage: 'galerie', alt: 'La lampe sur la table de chevet' }, { titre: 'Les mains', prompt: 'Hands clipping the lamp', format: '4:5', usage: 'galerie', alt: 'La pince en main' }, { titre: 'Carré', prompt: 'Flat lay', format: '1:1', usage: 'reseaux', alt: 'Vue de dessus' }] };
  if (outil === 'strategie_seo') return { principal: { mot_cle: 'Lampe de lecture à pince', intention: 'transactionnelle', volume: 'moyen', difficulte: 3, pourquoi: 'Réaliste' }, secondaires: [{ mot_cle: 'lampe pour lire au lit', intention: 'commerciale', volume: 'moyen', difficulte: 2 }], longue_traine: ['lampe lecture sans déranger'], questions: ['Quelle lampe pour lire au lit sans déranger ?'], serp: { resultats: ['Amazon', 'comparatifs'], lecture: 'Des comparatifs : place pour un guide.' }, balises: { title: 'Lampe de lecture à pince rechargeable | Lumo', description: 'Lampe de lecture à pince : une lumière chaude sur la page, 40 h d\'autonomie, sans réveiller votre voisin. Livraison offerte.', h1: 'Lampe de lecture à pince' }, guides: [{ titre: 'Comment lire au lit sans déranger', mot_cle: 'lire au lit sans déranger', angle: 'Le couple', plan: ['La lumière', 'La position'] }, { titre: 'Quelle lampe pour lire le soir', mot_cle: 'lampe pour lire le soir', angle: 'Comparatif', plan: [] }, { titre: 'Lumière chaude ou froide pour lire', mot_cle: 'lumière chaude lecture', angle: 'Les yeux', plan: [] }], sources: [] };
  if (outil === 'guides') { const para = 'Une lampe de lecture bien placée éclaire la page sans inonder la pièce, et votre voisin continue de dormir pendant que vous tournez les pages tranquillement. '; const g = (t) => ({ titre: t, description: 'Nos conseils pour ' + t.toLowerCase() + '.', chapo: 'La réponse courte : une lumière chaude, dirigée vers la page. Voici comment faire.', sections: [1, 2, 3, 4].map((k) => ({ titre: 'Partie ' + k + ' de ' + t, paragraphes: [para.repeat(5), para.repeat(4)], liste: ['Un conseil', 'Un autre'] })), faq: [{ q: 'Combien de lumens ?', r: 'Entre 50 et 100 suffisent.' }], appel: 'Lumo éclaire la page, pas la chambre.' }); return { guides: [g('Comment lire au lit sans déranger'), g('Quelle lampe pour lire le soir'), g('Lumière chaude ou froide pour lire')] }; }
  if (outil === 'google_ads') return { strategie: 'Une campagne Recherche serrée sur la lecture au lit, puis Shopping.', groupes: [{ nom: 'Lampe lecture lit', mots_cles: [{ texte: 'lampe de lecture pince', correspondance: 'exacte' }, { texte: 'lampe pour lire au lit', correspondance: 'expression' }], titres: ['Lampe de lecture à pince', 'Lisez sans réveiller', 'Livraison offerte', 'Ce titre est beaucoup trop long pour Google Ads', '40 h d\'autonomie'], descriptions: ['Une lumière chaude sur la page, pas dans la chambre. 40 h d\'autonomie.', 'Pince 4 cm, 3 teintes, recharge USB-C. 30 jours pour changer d\'avis.'], chemins: ['lampe lecture', 'a-pince'] }], negatifs: ['gratuit', 'occasion'], accroches: ['Livraison offerte', 'Retours 30 jours', 'Une accroche beaucoup trop longue ici'], liens_annexes: [{ texte: 'Nos guides', ligne1: 'Lire au lit', ligne2: 'Sans déranger', page: 'guide' }], shopping: { titre_produit: 'Lampe de lecture à pince rechargeable Lumo, lumière chaude, 40 h', conseils: ['Photo sur fond blanc'] }, calendrier: [{ jour: 'J1', action: 'Lancer en pause, vérifier, activer' }] };
  if (outil === 'pub_social') return { strategie: 'Cinq angles en UGC, tests par angle.', angles: [{ nom: 'Le voisin qui dort', accroche: 'Il dort. Moi je finis mon livre.', probleme: 'La lumière réveille', promesse: 'Lire sans réveiller', preuve: 'Faisceau orienté', format: 'ugc', script: ['0-3 s : plan sur le voisin qui dort', '3-6 s : la lampe s\'allume sur la page'], texte: 'Lire au lit sans réveiller personne.', titre: 'Lumo, la lampe à pince', appel: 'Voir la lampe', cible: 'Claire' }], audiences: [{ nom: 'Booktok', plateforme: 'tiktok', ciblage: 'Intérêts lecture' }], tests: ['Un angle à la fois'], createurs: ['Lectrices booktok'] };
  if (outil === 'rapport') return { resume: 'La boutique est en ligne, la marge tient au scénario bon. Décision : monter le prix à 31,90 € ou vendre des lots.', etat: [{ pole: 'Marque', statut: 'pret', detail: 'Logo et charte prêts' }], decisions: [{ decision: 'Ouvrir les ventes', pourquoi: 'Tout est prêt', qui: 'louis' }], risques: [{ risque: 'Coût de pub', impact: 4, parade: 'Lots' }], plan: [{ semaine: 1, objectif: '20 ventes', actions: ['Lancer TikTok'] }], kpi: [{ nom: 'Coût par vente', cible: '< 21 €', frequence: 'chaque jour' }] };
  if (outil === 'radar') return { produits: [{ nom: 'Lampe de lecture à pince', niche: 'Lecteurs du soir en couple', description: 'Une lampe à pince', probleme: 'La lumière réveille', pourquoi: ['Douleur forte', 'Démontrable'], public: 'Lecteurs', preuves: ['10 M de vues #booktok (décembre 2026)'], demande: 4, tendance: 'hausse', concurrence: 3, demonstrable: 5, risque: 2, risques: ['Batterie'], prix_marche_bas: 15, prix_marche_haut: 45, prix_conseille: 31.5, cout_achat_eur: 4.7, port_eur: 2, entrepot: 'chine', saisonnalite: 'Noël', angle: 'Lire sans réveiller', strategie: 'Lots de 2 pour les couples', structure_site: ['Héros immersif', 'Avant après'], idees_pub: ['Le voisin qui dort'], mots_cles_en: 'clip book light', lien_fournisseur: 'https://fr.aliexpress.com/item/1005003.html', sources: [{ titre: 'TikTok', url: 'https://www.tiktok.com/tag/booktok' }] }, { nom: 'Gourde filtrante', niche: 'Randonneurs', probleme: 'Eau', pourquoi: ['Utile'], demande: 3, tendance: 'stable', concurrence: 5, demonstrable: 2, risque: 4, prix_conseille: 19.9, cout_achat_eur: 9, port_eur: -1, entrepot: 'chine', angle: 'Boire partout', mots_cles_en: 'filter bottle', lien_fournisseur: '' }, { nom: 'Produit sans coût', niche: 'x', probleme: 'x', pourquoi: [], demande: 3, tendance: 'stable', concurrence: 3, demonstrable: 3, risque: 3, prix_conseille: 20, cout_achat_eur: 0, entrepot: 'chine', angle: 'x', mots_cles_en: 'x' }], tendances: ['Booktok'], methode: 'TikTok et Amazon.' };
  if (outil === 'relecture') return { note: 8.5, corrections: [{ champ: 'accroche', avant: 'Votre voisin dort, vous lisez.', apres: 'Votre voisin dort. Vous lisez.', raison: 'rythme' }, { champ: 'puces.2', avant: 'Se pince partout', apres: 'Se pince sur le lit, le bureau, le livre', raison: 'concret' }, { champ: 'details.0.texte', avant: 'texte qui n\'existe pas', apres: 'x', raison: 'test' }], alertes: ['Vérifie le marquage CE de la batterie avant de vendre.'], bloquant: !!CLAUDE.bloque, raison_blocage: CLAUDE.bloque ? 'promesse de santé' : '' };
  throw new Error('outil inconnu ' + outil + ' ' + prompt.slice(0, 40));
}
CL.forcer(async (url, o) => {
  if (/\/models/.test(url)) return repJson(200, { data: [] });
  const body = JSON.parse(o.body);
  if (CLAUDE.panne > 0) { CLAUDE.panne--; return repJson(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }); }
  const outil = body.tools[0].name;
  const prompt = (body.messages[0].content || []).map ? [].concat(body.messages[0].content).map((b) => (typeof b === 'string' ? b : b.text || (b.type === 'image' ? '[image ' + b.source.url + ']' : ''))).join('\n') : String(body.messages[0].content);
  CLAUDE.appels.push({ outil, prompt, model: body.model });
  return enFlux({ model: body.model, content: [{ name: outil, input: sortieDe(outil, prompt) }] });
});

// fal : Recraft V4.1 (symboles SVG) et Nano Banana 2.1 (mises en scène), et leurs fichiers
const FALX = { appels: [], n: 0 };
function jpeg(w, h, graine) { const b = Buffer.alloc(40); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[3] = 0xc0; b.writeUInt16BE(17, 4); b[6] = 8; b.writeUInt16BE(h, 7); b.writeUInt16BE(w, 9); crypto.createHash('sha256').update(String(graine)).digest().copy(b, 12, 0, 28); return b; }
FAL.forcer(async (url, o) => {
  if (/^https:\/\/fal\.run\//.test(url)) {
    const modele = url.replace('https://fal.run/', ''), corps = JSON.parse(o.body);
    FALX.appels.push({ modele, corps });
    const k = ++FALX.n;
    if (/recraft/.test(modele)) return repJson(200, { images: [{ url: 'https://v3.fal.media/files/test/symbole-' + k + '.svg', content_type: 'image/svg+xml' }] });
    if (/nano-banana/.test(modele)) return repJson(200, { images: [{ url: 'https://v3.fal.media/files/test/rendu-' + k + '.jpg', width: 1600, height: 2000 }] });
    return repJson(404, { detail: 'modèle inconnu' });
  }
  if (/\.svg$/.test(url)) { const t = '<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><path fill="rgb(255,255,255)" d="M0 0H1024V1024H0Z"/><circle cx="512" cy="512" r="300" fill="#c2410c"/><script>alert(1)</script></svg>'; return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(t).buffer }; }
  if (/\.jpg$/.test(url)) { const b = jpeg(1600, 2000, url); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }
  return repJson(404, {});
});
// CJ Dropshipping : un jeton, une recherche, une variante en stock en Allemagne, le port depuis la Chine et l'Allemagne
const CJX = { appels: [] };
CJ.forcer(async (url, o) => {
  const u = new URL(url), p = u.pathname.replace('/api2.0/v1', '');
  CJX.appels.push(p);
  const ok = (data) => repJson(200, { code: 200, result: true, message: 'Success', data, success: true });
  if (p === '/authentication/getAccessToken') { const b = JSON.parse(o.body); return /^CJ0+@api@/.test(b.apiKey) ? ok({ accessToken: 'jeton-cj-test', accessTokenExpiryDate: '2027-01-01' }) : repJson(200, { code: 1600001, result: false, message: 'Invalid API key', data: null }); }
  if (o.headers['CJ-Access-Token'] !== 'jeton-cj-test') return repJson(200, { code: 1600001, result: false, message: 'Invalid token', data: null });
  if (p === '/product/listV2') return ok({ content: [{ productList: [{ id: 'P1001', nameEn: 'Clip Book Light Rechargeable', sku: 'CJLA1', bigImage: 'https://cf.cjdropshipping.com/p1.jpg', sellPrice: '4.00', nowPrice: '4.00', listedNum: 2310, totalVerifiedInventory: 900 }] }] });
  if (p === '/product/query') return ok({ productNameEn: 'Clip Book Light Rechargeable', productWeight: 120, variants: [{ vid: 'V1001', variantNameEn: 'Black', variantSellPrice: 4.0, variantWeight: 120, inventories: [{ countryCode: 'CN', totalInventory: 500 }, { countryCode: 'DE', totalInventory: 80 }] }] });
  if (p === '/logistic/freightCalculate') { const b = JSON.parse(o.body); return ok(b.startCountryCode === 'DE' ? [{ logisticName: 'DHL DE', logisticPrice: 4.2, logisticAging: '3-6' }] : [{ logisticName: 'CJPacket', logisticPrice: 3.5, logisticAging: '8-15' }, { logisticName: 'Express', logisticPrice: 12, logisticAging: '5-8' }]); }
  return repJson(404, { code: 404, result: false, message: 'non simulé ' + p });
});

// Vercel : le projet public des boutiques, les fichiers par empreinte, les déploiements
const VC = { projet: null, fichiers: new Map(), deploiements: [], etat: 'READY' };
const vrep = (code, d) => ({ ok: code < 300, status: code, text: async () => JSON.stringify(d) });
V.forcer(async (url, o) => {
  const u = new URL(url), p = u.pathname, m = o.method;
  if (p === '/v2/teams') return vrep(200, { teams: [{ id: 'team_test' }] });
  if (m === 'GET' && p === '/v9/projects/comptoir-boutiques') return VC.projet ? vrep(200, VC.projet) : vrep(404, { error: { code: 'not_found', message: 'Project not found' } });
  if (m === 'POST' && p === '/v11/projects') { const b = JSON.parse(o.body); VC.projet = { id: 'prj_boutiques', name: b.name, ssoProtection: { deploymentType: 'all' } }; return vrep(200, VC.projet); }
  if (m === 'PATCH' && p === '/v9/projects/prj_boutiques') { VC.projet = Object.assign({}, VC.projet, { ssoProtection: null }); VC.public = true; return vrep(200, VC.projet); }
  if (m === 'GET' && p === '/v9/projects/prj_boutiques/domains') return vrep(200, { domains: [{ name: 'comptoir-boutiques.vercel.app' }] });
  if (m === 'POST' && p === '/v2/files') { const sha = o.headers['x-vercel-digest']; assert.strictEqual(crypto.createHash('sha1').update(o.body).digest('hex'), sha, 'fichier envoyé = son empreinte'); VC.fichiers.set(sha, o.body); return vrep(200, {}); }
  if (m === 'POST' && p === '/v13/deployments') {
    const b = JSON.parse(o.body);
    const manquants = b.files.map((f) => f.sha).filter((s) => !VC.fichiers.has(s));
    if (manquants.length) return vrep(400, { error: { code: 'missing_files', message: 'Missing files', missing: manquants } });
    const id = 'dpl_' + (VC.deploiements.length + 1);
    VC.deploiements.push({ id, files: b.files, meta: b.meta });
    return vrep(200, { id, url: 'comptoir-boutiques-' + id + '.vercel.app' });
  }
  if (m === 'GET' && /^\/v13\/deployments\//.test(p)) return vrep(200, { id: p.split('/').pop(), readyState: VC.etat, errorMessage: VC.etat === 'ERROR' ? 'Build failed' : null });
  if (m === 'GET' && /^\/v1\/registrar\/domains\/[^/]+\/availability$/.test(p)) { const d = decodeURIComponent(p.split('/')[4]); return vrep(200, { available: ['lumo.fr', 'liseo.fr', 'liseo.com'].indexOf(d) >= 0 }); }
  return vrep(404, { error: { message: 'non simulé ' + m + ' ' + p } });
});
function fichierDeploye(chemin, n) {
  const d = VC.deploiements[n == null ? VC.deploiements.length - 1 : n];
  const f = d.files.find((x) => x.file === chemin);
  return f ? VC.fichiers.get(f.sha).toString('utf8') : null;
}

// Stripe : les sessions de paiement
const ST = { sessions: new Map(), params: [], refusBranding: false };
function deform(corps) {
  const out = {};
  String(corps || '').split('&').filter(Boolean).forEach((kv) => { const [k, v] = kv.split('=').map(decodeURIComponent); out[k] = v; });
  return out;
}
P.forcer(async (url, o) => {
  const u = new URL(url), p = u.pathname, m = o.method;
  if (!/^Bearer sk_(test|live)_/.test(o.headers.Authorization)) return repJson(401, { error: { message: 'Invalid API Key provided', type: 'invalid_request_error' } });
  if (/sk_test_refusee/.test(o.headers.Authorization)) return repJson(401, { error: { message: 'Invalid API Key provided', type: 'invalid_request_error' } });
  if (m === 'GET' && p === '/v1/checkout/sessions' && u.searchParams.get('status') === 'complete') return repJson(200, { data: Array.from(ST.sessions.values()).filter((s) => s.payment_status === 'paid'), has_more: false });
  if (m === 'GET' && p === '/v1/checkout/sessions') return repJson(200, { data: [], has_more: false });
  if (m === 'POST' && p === '/v1/checkout/sessions') {
    const f = deform(o.body);
    if (ST.refusBranding && f['branding_settings[button_color]']) return repJson(400, { error: { message: 'Received unknown parameter: branding_settings', param: 'branding_settings', type: 'invalid_request_error' } });
    ST.params.push(f);
    const id = 'cs_test_' + crypto.randomBytes(12).toString('hex');
    const total = Object.keys(f).filter((k) => /^line_items\[\d+\]\[price_data\]\[unit_amount\]$/.test(k)).reduce((s, k) => s + Number(f[k]) * Number(f[k.replace('[price_data][unit_amount]', '[quantity]')]), 0);
    const meta = {}; Object.keys(f).forEach((k) => { const x = /^metadata\[(.+)\]$/.exec(k); if (x) meta[x[1]] = f[k]; });
    const port = Number(f['shipping_options[0][shipping_rate_data][fixed_amount][amount]'] || 0);
    ST.sessions.set(id, { id, object: 'checkout.session', url: 'https://checkout.stripe.com/c/pay/' + id, payment_status: 'unpaid', status: 'open', livemode: false, amount_total: total + port, currency: 'eur', metadata: meta, created: Math.floor(Date.now() / 1000), total_details: { amount_shipping: port } });
    return repJson(200, ST.sessions.get(id));
  }
  if (m === 'GET' && /^\/v1\/checkout\/sessions\//.test(p)) { const s = ST.sessions.get(decodeURIComponent(p.split('/').pop())); return s ? repJson(200, s) : repJson(404, { error: { message: 'No such checkout.session', type: 'invalid_request_error' } }); }
  return repJson(404, { error: { message: 'non simulé ' + m + ' ' + p } });
});
function payer(id, client) {
  const s = ST.sessions.get(id);
  Object.assign(s, { payment_status: 'paid', status: 'complete', customer_details: { email: client.email, name: client.nom, phone: '+33600000000', address: { line1: '3 rue des Lilas', city: 'Lyon', postal_code: '69003', country: 'FR' } }, collected_information: { shipping_details: { name: client.nom, address: { line1: '3 rue des Lilas', city: 'Lyon', postal_code: '69003', country: 'FR' } } } });
}
// la boîte mail de la tour
const MAILS = [];
M.forcer({ envoyer: async (raw, o) => { MAILS.push({ raw: raw.toString('utf8'), o }); } });

/* ── de fausses requêtes HTTP ── */
let COOKIE = null;
async function api(methode, corps, opts) {
  opts = opts || {};
  const headers = { host: 'tour.test', 'user-agent': 'Mozilla/5.0 (Macintosh) Safari/605.1', 'x-real-ip': opts.ip || '81.1.2.3' };
  if (methode === 'POST') { headers.origin = opts.origine || 'https://tour.test'; headers['content-type'] = opts.type || 'application/json'; }
  const ck = opts.cookie !== undefined ? opts.cookie : COOKIE;
  if (ck) headers.cookie = '__Host-studio=' + ck;
  if (opts.auth) headers.authorization = opts.auth;
  const req = { method: methode, headers, query: methode === 'GET' ? corps : undefined, body: methode === 'POST' ? (opts.brut ? JSON.stringify(corps) : corps) : undefined, url: '/api/comptoir' };
  let code = 0, txt = '', cookies = [];
  const entetes = {};
  const res = { setHeader(k, v) { entetes[k.toLowerCase()] = v; if (k === 'Set-Cookie') cookies = [].concat(v); }, getHeader(k) { return k === 'Set-Cookie' ? cookies : entetes[k.toLowerCase()]; }, end(t) { txt = t; }, set statusCode(c) { code = c; }, get statusCode() { return code; } };
  await comptoir(req, res);
  const c = cookies.map((x) => /^__Host-studio=([^;]*)/.exec(x)).filter(Boolean).pop();
  if (c && opts.garder !== false) COOKIE = c[1] || null;
  let d = {};
  if (/json/.test(entetes['content-type'] || '')) d = JSON.parse(txt || '{}');
  return { code, d, entetes, txt };
}
// la boutique en ligne parle à la tour : sans cookie, en texte brut, depuis son domaine
const client = (corps, ip) => api('POST', corps, { origine: 'https://comptoir-boutiques.vercel.app', type: 'text/plain;charset=UTF-8', brut: true, cookie: null, ip: ip || '90.1.1.1' });

async function compte(identifiant, prenom, mdp, avecCle) {
  const c = (await db.insert('hq_createurs', { identifiant, prenom, statut: 'active', mdp: await A.hacher(mdp), gen: 0, reglages: { budget_jour: 5, qualite: 'standard' }, secrets: {}, couts: {}, journal: [] }))[0];
  if (avecCle) await db.update('hq_createurs', { secrets: { claude: Object.assign(SEC.chiffrer('sk-ant-api03-' + identifiant + '-cle-de-test-0123456789', 'claude:' + c.id), { etat: 'ok' }) } }, { eq: { id: c.id } });
  return db.one('hq_createurs', { eq: { id: c.id } });
}

(async function () {
  /* 1. les calculs : prix, lots, livraison, palettes, noms */
  const lots = K.lots({ prix: 29.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }, { quantite: 3, remise_pct: 25 }] });
  egal(lots.map((l) => l.total), [29.9, 49.9, 66.9], 'les lots finissent à ,90 sous le prix remisé');
  egal(lots.map((l) => l.remise), [0, 17, 25], 'la remise affichée est celle qui sort vraiment du prix');
  egal(lots.filter((l) => l.etiquette).map((l) => l.quantite), [3], 'une seule étiquette factuelle, sur le meilleur prix à l\'unité');
  egal(K.lots({ prix: 19.9, lots: [{ quantite: 2, remise_pct: 10 }] }).map((l) => l.quantite), [1, 2], 'l\'unité est toujours proposée');
  egal(K.arrondiPsy(50.83), 49.9, 'arrondi psychologique sous le montant');
  const d0 = new Date('2026-12-18T10:00:00Z');           // un vendredi
  const liv = K.datesLivraison({ livraison: { delai_min: 3, delai_max: 6 } }, { preparation_jours: 1 }, d0);
  egal([liv.jours_min, liv.jours_max, liv.min.toISOString().slice(0, 10), liv.max.toISOString().slice(0, 10)], [4, 7, '2026-12-24', '2026-12-29'], 'jours ouvrés : ni samedi ni dimanche');
  egal(K.fraisLivraison({ livraison: { gratuite: false, prix: 4.9, seuil_gratuite: 50 } }, 49), 4.9, 'frais sous le seuil');
  egal(K.fraisLivraison({ livraison: { gratuite: false, prix: 4.9, seuil_gratuite: 50 } }, 50.9), 0, 'offerte au-delà du seuil');
  const lum = (h) => { const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  DA.IDS.forEach((id) => ['#FFFF00', '#0B0B0B', '#7FD1AE', null].forEach((accent) => {
    const p = DA.composer({ direction: id, accent }).palette;
    vrai(contraste(p.encre, p.fond) >= 7, id + ' : texte lisible');
    vrai(contraste(p.sur_btn, p.btn) >= 4.5, id + ' ' + accent + ' : bouton lisible (' + contraste(p.sur_btn, p.btn).toFixed(2) + ')');
    vrai(contraste(p.accent_texte, p.fond) >= 4.5, id + ' ' + accent + ' : accent en texte lisible');
  }));
  egal([K.slugDe('Élan & Cie'), K.prefixeCommande('Lumo'), K.prefixeCommande('Ô'), P.suffixeReleve('Maison Lumière Paris')], ['elan-cie', 'LUM', 'OBT', 'MAISON'], 'adresse, préfixe de commande, nom sur le relevé');
  // l'économie : calculée par le code, jamais par l'IA
  const u1 = E.uniteDeVente({ prix: 29.9, achat: 6.4, port: 3.5, hors_ue: true });
  egal([u1.cout_rendu.droit, u1.cout_rendu.tva_import, u1.cout_rendu.total, u1.paiement, u1.marge, u1.roas_seuil], [3, 2.58, 15.48, 0.7, 13.32, 2.24], 'coût rendu (droit de 3 €, TVA d\'import), frais Stripe, marge, ROAS de rentabilité');
  const u2 = E.uniteDeVente({ prix: 29.9, achat: 6.4, port: 3.5, hors_ue: false, assujetti: true });
  egal([u2.cout_rendu.droit, u2.cout_rendu.tva_import, u2.tva_vente], [0, 0, 4.98], 'depuis l\'Europe : ni droit ni TVA d\'import ; assujetti : la TVA sort du prix');
  const bil = E.bilan({ prix: 29.9, achat: 6.4, port: 3.5, hors_ue: true });
  egal([bil.scenarios.map((x) => x.cpa), bil.verdict, bil.prix_rentable_moyen], [[37.5, 22.5, 15], 'difficile', 39.9], 'trois scénarios de pub, un verdict franc, le prix qui rend la vente rentable');
  egal(E.score({ demande: 4, concurrence: 3, demonstrable: 5, tendance: 'hausse', risque: 2 }, u1).total, 82, 'un score sur 100 dont chaque critère se voit');
  egal([E.enEur(10, 'USD', { USD: 0.9 }), E.enEur(100, 'CNY', { CNY: 0.125 })], [9, 12.5], 'les devises des fournisseurs ramenées en euros');
  // les polices de la charte arrivent dans la vitrine, à une graisse que la police sait faire
  const daP = DAm.composer({ direction: 'atelier', polices: { titre: 'youngserif', texte: 'inter' } });
  vrai(/--f-titre:"Young Serif"/.test(DAm.variables(daP)) && /--t-poids:400/.test(DAm.variables(daP)) && DAm.polices(daP).map((x) => x.fichier).join() === 'youngserif.woff2,inter.woff2', 'les polices choisies par Salomé, chargées et réglées');
  // le SVG d'un logo : rien qui s'exécute, rien qui va chercher ailleurs, le fond plein retiré
  const OUT = require('../lib/comptoir/outils');
  const sv = OUT.assainir('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="#fff" d="M0 0H100V100H0Z"/><script>x()</script><a href="https://x"><path onclick="x()" d="M1 1"/></a><image href="https://e/x.png"/><circle r="4" fill="url(https://e/p)"/></svg>');
  vrai(!/script|onclick|href=|<image|https:/.test(sv) && /<path d="M1 1"\/>/.test(sv) && !/M0 0H100/.test(sv), 'le logo assaini');
  const vs = OUT.composer({ nom: 'Lumo', typo: 'fraunces', poids: 620, casse: 'normal', encre: '#241f1a', accent: '#c2410c', symbole: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' });
  vrai(['mot', 'monogramme', 'horizontal', 'vertical', 'symbole'].every((k) => /^<svg[^>]+viewBox="[\d. ]+"/.test(vs[k])) && ['mot', 'monogramme', 'horizontal', 'vertical'].every((k) => /<path/.test(vs[k])) && /<circle/.test(vs.symbole) && !/<text/.test(vs.mot), 'le mot du logo dessiné en contours (aucune police à charger), en cinq versions');

  /* 2. la vitrine : toutes les pages, sans tiret long, sans trou, et rien ne passe sans être échappé */
  const fixe = {
    id: 9, slug: 'lumo', nom: 'Lumo', statut: 'en_ligne', produit: { nom_generique: 'Lampe', variantes: [{ option: 'Couleur', valeurs: [{ nom: 'Noir', couleur: '#111111', image: 'a' }, { nom: 'Crème', couleur: '#eeeeee', image: 'b' }] }] },
    offre: { prix: 29.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 2, remise_pct: 15 }], livraison: { gratuite: true, delai_min: 4, delai_max: 8 } },
    marque: { nom: 'Lumo', slogan: 'La lumière qui lit avec vous' }, da: DA.composer({ direction: 'atelier' }),
    contenu: AG.nettoyerContenu(Object.assign({}, TEXTES, { titre_produit: 'Lumo <script>alert(1)</script>', accroche: 'Une "accroche" & <b>gras</b>' })),
    images: [{ sha: 'a', chemin: 'b/9/a.png', largeur: 1600, hauteur: 1600, garde: true, role: 'produit', ordre: 0 }, { sha: 'b', chemin: 'b/9/b.png', largeur: 1200, hauteur: 1200, garde: true, role: 'produit', ordre: 1 }],
    reglages: { pays: ['FR', 'BE'], ventes: true, retours_jours: 30, preparation_jours: 1, email: 'bonjour@lumo.test', mediateur: { nom: 'CM2C', url: 'https://www.cm2c.net' } }
  };
  const vendeurTest = { prenom: 'Louis', nom: 'Renault', entreprise: 'NOVALEM', forme: 'Entreprise individuelle (micro-entreprise)', adresse: '1 rue du Test', cp: '97170', ville: 'Petit-Bourg', siret: '12345678900011', email: 'contact@novalem.test' };
  const ctx = PUB.contexteLive(fixe, 'comptoir-boutiques.vercel.app', vendeurTest, { cle: 'sk_test_x', mode: 'test' });
  const pages = VT.rendre(fixe, ctx);
  egal(pages.map((f) => f.chemin), ['index.html', 'merci/index.html', 'suivi/index.html', 'contact/index.html', 'retractation/index.html', 'livraison-retours/index.html', 'cgv/index.html', 'mentions-legales/index.html', 'confidentialite/index.html', 'sitemap.xml', 'llms.txt', 'flux/google.xml'], 'toutes les pages de la boutique, et son flux Google Shopping');
  const fluxXml = pages.find((f) => f.chemin === 'flux/google.xml').contenu;
  vrai(/<g:price>29\.90 EUR<\/g:price>/.test(fluxXml) && (fluxXml.match(/<item>/g) || []).length === 2 && /<g:color>Crème<\/g:color>/.test(fluxXml) && /<g:availability>in_stock/.test(fluxXml), 'le flux Shopping : un article par couleur, le vrai prix, en stock quand les ventes sont ouvertes');
  const tout = pages.map((f) => f.contenu).join('\n');
  vrai(!/[—–]/.test(tout), 'aucun tiret long dans la boutique');
  vrai(!/undefined|NaN|\[object Object\]/.test(tout), 'aucun trou dans la boutique');
  vrai(!/<script>alert|<b>gras/.test(tout) && /Lumo alert\(1\)/.test(tout) && /Une &quot;accroche&quot; &amp; gras/.test(tout), 'un texte de l\'équipe ne devient jamais du code (balises retirées, le reste échappé)');
  const brut = VT.rendre(Object.assign({}, fixe, { contenu: Object.assign({}, fixe.contenu, { titre_produit: 'Lumo <img src=x onerror=alert(1)>' }) }), ctx).filter((x) => /\.html$/.test(x.chemin)).map((x) => x.contenu).join('');
  vrai(!/<img src=x/.test(brut) && /Lumo &lt;img src=x/.test(brut), 'même un texte non nettoyé reste échappé dans les pages');
  const accueil = pages[0].contenu;
  vrai(/Boutique en test/.test(accueil), 'une clé de test se voit sur la boutique');
  vrai(/\/_vercel\/image\?url=%2Fb%2Flumo%2Fimg%2Fa\.png&amp;w=1080/.test(accueil), 'les photos passent par l\'optimisation de Vercel');
  vrai(!/Sous dix jours/.test(accueil) && /Comptez \d+ à \d+ jours ouvrés/.test(accueil) && /livre de poche/.test(accueil), 'la livraison de la FAQ vient du code (vrais délais), pas de l\'équipe ; « livre » n\'est pas « livré »');
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(accueil)[1]);
  vrai(JSON.stringify(ld).includes('"price":"29.90"') && JSON.stringify(ld).includes('MerchantReturnPolicy'), 'données produit pour Google : prix, retours');
  const cgv = pages.find((f) => f.chemin === 'cgv/index.html').contenu;
  vrai(/L\. ?217-3|garantie légale de conformité/i.test(cgv) && /CM2C/.test(cgv) && /14 jours/.test(cgv), 'CGV : garanties légales, médiateur, rétractation');
  vrai(/Louis Renault, entrepreneur individuel \(EI\)/.test(pages.find((f) => f.chemin === 'mentions-legales/index.html').contenu), 'mentions légales : l\'entrepreneur individuel est nommé comme tel');
  egal(L.manques({ prenom: 'Louis', nom: 'Renault' }).length, 3, 'mentions incomplètes repérées (adresse, SIRET, email)');
  // « Renoncer au contrat ici » (article L. 221-21) : sur chaque page, une page à part en deux temps, et les textes qui en parlent
  vrai(pages.filter((f) => /\.html$/.test(f.chemin)).every((f) => /<a href="\/b\/lumo\/retractation\/">Renoncer au contrat ici<\/a>/.test(f.contenu)), 'le lien « Renoncer au contrat ici » est sur chaque page');
  const pr = pages.find((f) => f.chemin === 'retractation/index.html').contenu;
  vrai(/<h1>Renoncer au contrat<\/h1>/.test(pr) && /name="nom" type="text" autocomplete="name" required/.test(pr) && /name="numero"/.test(pr) && /Email pour recevoir l'accusé de réception/.test(pr) && /<section data-verifier hidden/.test(pr) && />Confirmer la rétractation<\/button>/.test(pr), 'la page : nom et prénom, commande, email de l\'accusé, puis « Confirmer la rétractation »');
  vrai(/content="noindex"/.test(pr) && !/retractation/.test(pages.find((f) => f.chemin === 'sitemap.xml').contenu) && /<noscript>[^]*bonjour@lumo\.test[^]*<\/noscript>/.test(pr), 'hors des moteurs ; sans JavaScript, elle donne l\'email');
  vrai(/Renoncer au contrat ici<\/a>, en bas de chaque page\. Si vous utilisez cette fonctionnalité en ligne, nous vous envoyons dans les meilleurs délais un accusé de réception/.test(cgv) && /sa date et son heure/.test(cgv), 'CGV : la fonction en ligne et son accusé de réception (annexe de l\'article R. 221-3)');
  vrai(/modèle de formulaire, mais ce n'est pas obligatoire/.test(pages.find((f) => f.chemin === 'livraison-retours/index.html').contenu), 'le modèle de formulaire reste, facultatif');
  const conf = pages.find((f) => f.chemin === 'confidentialite/index.html').contenu;
  vrai(!/ni outil de mesure d'audience/.test(conf) && /sans cookie/.test(conf) && /vous rétractez en ligne/.test(conf), 'confidentialité : la mesure d\'audience telle qu\'elle est, les données de la rétractation');
  vrai(/Rétractation en ligne : https:\/\/comptoir-boutiques\.vercel\.app\/b\/lumo\/retractation\//.test(pages.find((f) => f.chemin === 'llms.txt').contenu), 'llms.txt donne la page de rétractation');
  vrai(/Vous changez d'avis \? Vous avez 30 jours après la réception : <a href="\/b\/lumo\/retractation\/">/.test(pages.find((f) => f.chemin === 'merci/index.html').contenu), 'la page merci rappelle le droit et son lien');

  /* 3. le compte de Louis entre dans le Comptoir */
  const louis = await compte('louis', 'Louis', 'une phrase de passe assez longue', true);
  let r = await api('GET', { op: 'etat' }, { cookie: null });
  egal([r.code, r.d.connecte], [200, false], 'sans session : pas connecté');
  r = await api('GET', { op: 'accueil' }, { cookie: null });
  egal(r.code, 401, 'le Comptoir est fermé sans session');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'pas le bon' }, { cookie: null });
  egal(r.code, 401, 'mauvais mot de passe');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'une phrase de passe assez longue' }, { cookie: null });
  egal(r.code, 200, 'connexion avec le compte du studio');
  r = await api('GET', { op: 'etat' });
  egal([r.d.connecte, r.d.ouvert, r.d.moi.louis], [true, true, true], 'Louis est chez lui');
  r = await api('GET', { op: 'accueil' });
  egal([r.code, r.d.boutiques.length, r.d.stripe.branche, r.d.directions.length], [200, 0, false, 10], 'accueil vide, Stripe pas branché, dix directions');
  vrai(r.d.directions.every((x) => x.palette && x.palette.accent && x.polices.length >= 1), 'chaque direction se montre (palette, polices)');
  r = await api('GET', { op: 'police', f: 'bodoni.woff2' }, { cookie: null });
  egal([r.code, r.entetes['content-type']], [200, 'font/woff2'], 'les polices de l\'aperçu');
  r = await api('GET', { op: 'police', f: '../../vercel.json' }, { cookie: null });
  egal(r.code, 404, 'pas de fichier hors des polices');
  r = await api('GET', { op: 'vitrine_js', v: require('../lib/comptoir/vitrine/client').VERSION }, { cookie: null });
  vrai(r.code === 200 && /immutable/.test(r.entetes['cache-control']), 'le programme de la vitrine, en cache long');

  /* 4. le radar d'Inès, puis une boutique entière : les 18 missions de l'entreprise */
  r = await api('POST', { op: 'cle_cj', cle: 'pas une cle' });
  egal(r.code, 400, 'une clé CJ mal formée est refusée');
  r = await api('POST', { op: 'cle_cj', cle: 'CJ000000@api@0123456789abcdef0123456789abcdef' });
  egal([r.code, r.d.cj, r.d.cj_fin], [200, true, 'cdef'], 'clé CJ branchée (et vérifiée chez CJ)');
  vrai(!/0123456789abcdef0123456789abcdef/.test(JSON.stringify((await db.one('hq_createurs', { eq: { id: louis.id } })).secrets)), 'la clé CJ est chiffrée en base');
  await db.update('hq_createurs', { secrets: Object.assign({}, (await db.one('hq_createurs', { eq: { id: louis.id } })).secrets, { fal: SEC.chiffrer('fal-cle-de-test-0123456789', 'fal:' + louis.id) }) }, { eq: { id: louis.id } });
  r = await api('POST', { op: 'budget', budget_jour: 500 });
  egal(r.code, 400, 'un budget au-delà du plafond est refusé');
  r = await api('POST', { op: 'budget', budget_jour: 12 });
  egal([r.code, r.d.budget_jour], [200, 12], 'budget IA du jour réglé depuis le Comptoir');
  r = await api('POST', { op: 'radar', theme: 'lecture et sommeil', prix_min: 20, prix_max: 50, budget: 25 });
  egal([r.code, r.d.idee.statut], [200, 'attente'], 'Inès reçoit la demande');
  const idee = r.d.idee.id;
  r = await api('POST', { op: 'radar_avancer', idee });
  egal([r.code, r.d.idee.statut], [200, 'fait'], 'Inès a cherché');
  const prods = r.d.idee.resultat.produits;
  egal(prods.length, 2, 'un produit sans coût fournisseur n\'est pas gardé');
  egal(prods[0].nom, 'Lampe de lecture à pince', 'le meilleur score en premier');
  vrai(prods[0].prix_verifie && prods[0].offre_cj && prods[0].achat === 3.6 && prods[0].entrepot === 'ue', 'son vrai prix CJ (API), entrepôt européen');
  vrai(prods[0].economie.unite.marge > 0 && prods[0].score.total > prods[1].score.total && prods[0].score.detail.marge >= 4, 'chiffres et score calculés par la tour');
  vrai(!prods[1].prix_verifie && !prods[1].offre_cj && prods[1].achat === 9, 'CJ ne remonte qu\'une lampe : la gourde garde l\'estimation d\'Inès (jamais le prix d\'un autre produit)');
  egal([CJ.pertinent('Clip Book Light Rechargeable', 'clip book light'), CJ.pertinent('Stainless Steel Water Bottle', 'filter water bottle'), CJ.pertinent('LED Strip Lights 5m RGB', 'led strip light'), CJ.pertinent('Book Light Rechargeable Reading Lamp', 'clip book light rechargeable')], [true, false, true, true], 'un résultat CJ compte seulement s\'il reprend les mots du produit');
  vrai(/Lecteurs du soir/.test(CLAUDE.appels[CLAUDE.appels.length - 1].prompt) === false && /lecture et sommeil/.test(CLAUDE.appels[CLAUDE.appels.length - 1].prompt), 'Inès suit le thème de Louis');
  r = await api('GET', { op: 'radar' });
  egal([r.code, r.d.idees.length], [200, 1], 'le radar garde ses recherches');
  r = await api('POST', { op: 'radar_lancer', idee, index: 0 });
  egal([r.code, r.d.boutique.statut, r.d.boutique.etape], [200, 'fabrication', 'produit'], 'Louis lance la boutique depuis le radar');
  const idRadar = r.d.boutique.id;
  let br = await db.one('hq_boutiques', { eq: { id: idRadar } });
  vrai(br.source.radar && br.source.radar.niche === 'Lecteurs du soir en couple' && /Niche : Lecteurs du soir en couple/.test(br.source.notes), 'la niche et l\'angle passent à l\'équipe');
  await api('POST', { op: 'archiver', id: idRadar });

  r = await api('POST', { op: 'creer', lien: 'pas un lien' });
  egal(r.code, 400, 'un lien invalide est refusé');
  r = await api('POST', { op: 'creer', lien: 'https://fr.aliexpress.com/item/1005001.html', notes: 'Vise les lecteurs du soir, prix autour de 30 €.' });
  egal(r.code, 200, 'boutique créée');
  const id = r.d.boutique.id;
  egal([r.d.boutique.statut, r.d.boutique.etape, r.d.boutique.chaine.length], ['fabrication', 'produit', 25], 'la chaîne commence par Nils (25 missions affichées, dont les bientôt)');
  const debutAppels = CLAUDE.appels.length;
  // Nils : la page, les photos, la fiche
  r = await api('POST', { op: 'avancer', id });
  egal([r.code, r.d.avance, r.d.boutique.etape], [200, true, 'fournisseurs'], 'Nils a lu le produit');
  let b = await db.one('hq_boutiques', { eq: { id } });
  egal(b.images.length, 3, 'trois photos gardées sur quatre (la trop petite est écartée)');
  egal(b.images.filter((i) => i.garde !== false).length, 2, 'Nils écarte la photo couverte de texte');
  vrai(b.images[0].role === 'produit' && b.images[0].alt, 'la meilleure photo ouvre la galerie, avec son texte alternatif');
  egal(b.produit.variantes[0].valeurs.map((x) => x.image ? 'ok' : 'non'), ['ok', 'ok'], 'chaque couleur pointe sa photo');
  vrai(/\[image https:\/\/stockage\.test\//.test(CLAUDE.appels[debutAppels].prompt), 'Nils voit les photos');
  vrai(/Rechargeable LED book light/.test(CLAUDE.appels[debutAppels].prompt) && /Vise les lecteurs du soir/.test(CLAUDE.appels[debutAppels].prompt), 'Nils lit la page et les consignes de Louis');
  // Sami : un passage de Claude surchargé, puis le comparatif (avec les vrais prix CJ)
  CLAUDE.panne = 2;
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.avance, r.d.boutique.chaine.find((x) => x.id === 'fournisseurs').etat], [false, 'attente'], 'Claude surchargé : la mission attend, sans erreur');
  b = await db.one('hq_boutiques', { eq: { id } });
  b.chaine.fournisseurs.attente_jusqu = null; await db.update('hq_boutiques', { chaine: b.chaine }, { eq: { id } });
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.avance, r.d.boutique.etape], [true, 'marche'], 'Sami a comparé');
  b = await db.one('hq_boutiques', { eq: { id } });
  const fo = b.dossier.fournisseurs;
  vrai(fo.offres.every((o) => /^https:\/\//.test(o.url)) && !fo.offres.some((o) => o.fournisseur === 'Vendeur douteux'), 'une offre sans vraie adresse est écartée');
  egal([fo.offres[0].fournisseur, fo.offres[0].entrepot, fo.offres[0].verifie, fo.offres[0].cout_rendu.total], ['CJ Dropshipping', 'ue', true, 7.38], 'le moins cher rendu en France : CJ, entrepôt allemand (prix et port réels de l\'API)');
  const ali = fo.offres.find((o) => o.plateforme === 'aliexpress');
  egal([ali.prix_unitaire, ali.port_fr, ali.cout_rendu.droit, ali.cout_rendu.total], [4.68, 1.89, 3, 11.48], 'AliExpress converti en euros, avec droit de douane et TVA d\'import');
  egal([b.produit.fournisseur.nom, b.produit.livraison.depuis, b.produit.livraison.delai_min, b.produit.livraison.delai_max], ['CJ Dropshipping', 'ue', 3, 6], 'la fiche prend le fournisseur retenu');
  vrai(CJX.appels.indexOf('/logistic/freightCalculate') >= 0, 'le port vient du devis de CJ');
  // les études : Camille, Victor (veille puis analyse), Chloé
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.etape, b.dossier.marche.niche_recommandee, b.dossier.marche.canaux.length, b.dossier.marche.sources.length], ['concurrents', 'Lecteurs du soir en couple', 1, 1], 'Camille : la niche, les canaux valides, les sources https seulement');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const cc = b.dossier.concurrents;
  egal([cc.liste.length, cc.lues], [3, 3], 'Victor trouve trois concurrents et la tour lit leurs pages (une adresse interne est refusée)');
  egal(cc.liste.map((x) => [x.prix, x.note, x.avis]), [[39.9, 4.6, 812], [24.9, 4.1, 96], [15.99, 4.3, 5120]], 'prix, notes et avis lus dans les pages');
  vrai(/48h/.test(cc.liste[0].livraison || '') && /30 jours/.test(cc.liste[0].retours || ''), 'livraison et retours des concurrents relevés');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const carte = b.dossier.analyse.carte;
  egal([carte.positions.map((x) => x.x), carte.prix_min, carte.prix_max], [[10, 3.7, 0], 15.99, 39.9], 'la carte de positionnement : le prix en abscisse, calculé par la tour');
  vrai(/Liseuse Lumière/.test(CLAUDE.appels[CLAUDE.appels.length - 1].prompt) && /39\.9/.test(CLAUDE.appels[CLAUDE.appels.length - 1].prompt), 'Victor analyse les pages réellement lues');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.etape, b.dossier.voix_client.personas.length, b.dossier.voix_client.douleurs[0].intensite], ['offre', 1, 5], 'Chloé : personas et douleurs, la plus forte d\'abord');
  // Ava : la grille de prix de la tour, puis l'économie de l'offre
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const pAva = CLAUDE.appels[CLAUDE.appels.length - 1].prompt;
  vrai(/Grille de la tour/.test(pAva) && /"prix":29\.9/.test(pAva) && /Lecteurs du soir en couple/.test(pAva), 'Ava choisit son prix sur la grille calculée et les études');
  egal([b.offre.prix, b.offre.economie.unite.marge, b.offre.economie.unite.roas_seuil, b.offre.economie.verdict, b.offre.economie.prix_rentable_moyen], [29.9, 21.42, 1.4, 'serre', 31.9], 'l\'économie de l\'offre : marge, ROAS de rentabilité, verdict, prix rentable');
  // la marque : Léna, Arthur (noms vérifiés), Salomé, Clémence (deux passages), Élise (trois passages)
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.etape, b.dossier.plateforme.niche.nom, b.dossier.plateforme.archetype], ['naming', 'Les lecteurs du soir', 'soignant'], 'Léna : la plateforme de marque');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.marque.nom, b.slug, b.dossier.naming.candidats.length, b.dossier.naming.domaines_verifies], ['Lumo', 'lumo', 3, true], 'Arthur : Lumina écartée (marque proche), Lumo retenu, doublons retirés, domaines vérifiés');
  egal(b.dossier.naming.candidats.find((x) => x.nom === 'Lumo').domaines, [{ domaine: 'lumo.fr', libre: true }, { domaine: 'lumo.com', libre: false }], 'lumo.fr libre, lumo.com pris (registre)');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.da.direction, b.da.polices, b.dossier.charte.palette.length, b.dossier.charte.typos.logo], ['atelier', { titre: 'youngserif', texte: 'albert' }, 3, 'fraunces'], 'Salomé : direction, polices de la charte, palette (couleur invalide retirée)');
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.encore, r.d.boutique.etape, r.d.boutique.chaine.find((x) => x.id === 'logo').etat], [true, 'logo', 'attente'], 'Clémence : trois pistes, le dessin suit au passage suivant');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const lgs = b.identite.logos;
  egal([lgs.length, lgs.map((x) => x.symbole), b.identite.choisi], [3, [true, true, false], 0], 'trois logos : deux symboles vectoriels (Recraft), un typographique');
  egal(FALX.appels.filter((x) => /recraft/.test(x.modele)).length, 2, 'deux symboles demandés à fal');
  vrai(FALX.appels[0].corps.colors.length === 1 && FALX.appels[0].corps.colors[0].r === b.da.palette.accent.match(/[0-9a-f]{2}/gi).map((x) => parseInt(x, 16))[0] && /no text/.test(FALX.appels[0].corps.prompt), 'aux couleurs de la charte, sans texte');
  const svgLogo = STOCK.get(lgs[0].fichiers.horizontal).toString();
  vrai(/<svg/.test(svgLogo) && !/script/.test(svgLogo) && /<path/.test(svgLogo) && STOCK.has(lgs[0].fichiers.monogramme), 'le logo horizontal est rangé, assaini, le monogramme aussi');
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.encore, r.d.boutique.etape], [true, 'rendus'], 'Élise écrit les scènes');
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.encore, r.d.boutique.chaine.find((x) => x.id === 'rendus').note], [true, '2 photo(s) d\'ambiance sur 4'], 'deux scènes par passage');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const gen = b.images.filter((i) => i.genere);
  egal([gen.length, gen.every((i) => i.role === 'ambiance' && i.garde), b.etape, b.da.hero, b.da.polices.titre], [4, true, 'mots_cles', 'immersif', 'youngserif'], 'quatre photos d\'ambiance, la grande image d\'ouverture prend le relais, les polices restent');
  vrai(FALX.appels.filter((x) => /nano-banana/.test(x.modele)).every((x) => x.corps.image_urls.length === 2 && x.corps.image_urls.every((u) => /stockage\.test/.test(u)) && /exactly as in the reference/.test(x.corps.prompt)), 'chaque scène part des vraies photos du produit');
  // le SEO et les textes : Sofia, Basile, Jeanne, puis l'audit de Hugo
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.etape, b.dossier.mots_cles.principal.mot_cle, b.dossier.mots_cles.guides.length], ['textes', 'lampe de lecture à pince', 3], 'Sofia : le mot-clé principal et trois guides');
  r = await api('POST', { op: 'avancer', id });
  const pBasile = CLAUDE.appels[CLAUDE.appels.length - 1].prompt;
  vrai(/lampe de lecture à pince/.test(pBasile) && /lire au lit/.test(pBasile) && /La lumière qui réveille/.test(pBasile), 'Basile écrit avec le mot-clé, les mots des clients et la plateforme');
  r = await api('GET', { op: 'apercu', id });
  vrai(r.code === 200 && /data-page="cgv"/.test(r.d.html) && /\/api\/comptoir\?op=police&amp;f=youngserif\.woff2/.test(r.d.html) && /noindex/.test(r.d.html) && /class="logo-img"/.test(r.d.html), 'l\'aperçu : liens internes, polices de la charte, logo dans l\'en-tête, jamais indexé');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.etape, b.guides.length, b.guides.every((g) => g.mots >= 700 && /^[a-z0-9-]+$/.test(g.slug))], ['audit', 3, true], 'Jeanne : trois guides de plus de 700 mots');
  r = await api('GET', { op: 'apercu', id, page: 'guides/' + b.guides[0].slug });
  vrai(/class="guide-produit"/.test(r.d.html) && /Comment lire au lit sans déranger/.test(r.d.html) && /"@type":"Article"/.test(r.d.html), 'un guide s\'affiche dans l\'aperçu, avec le produit et ses données');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const au = b.dossier.audit;
  vrai(au.score >= 80 && au.checks.find((x) => x.id === 'guides').ok && au.checks.find((x) => x.id === 'donnees').ok && au.checks.find((x) => x.id === 'maillage').ok, 'Hugo : audit SEO ' + au.score + '/100 sur les vraies pages');
  egal(b.chaine.audit.cout, 0, 'l\'audit ne coûte rien (le code lit les pages)');
  // Rose : corrections appliquées, celles qui ne collent pas sont laissées, la mise en ligne attend l'identité du vendeur
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.contenu.accroche, b.contenu.puces[2], b.controle.non_appliquees], ['Une lumière chaude posée sur votre page. Votre voisin dort. Vous lisez.', 'Se pince sur le lit, le bureau, le livre', 1], 'Rose corrige ce qui existe, ignore le reste');
  egal(b.etape, 'mise_en_ligne', 'il reste la mise en ligne');
  r = await api('POST', { op: 'avancer', id });
  egal(r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat, 'bloque', 'pas de mise en ligne sans mentions légales complètes');
  vrai(/SIRET|adresse/.test(r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').erreur), 'Théo dit ce qui manque');
  // Louis complète le vendeur, relance : Théo publie
  r = await api('POST', { op: 'vendeur', vendeur: Object.assign({}, vendeurTest, { siret: '123 456' }) });
  egal(r.code, 400, 'un SIRET incomplet est refusé');
  r = await api('POST', { op: 'vendeur', vendeur: vendeurTest });
  egal([r.code, r.d.vendeur_manque.length], [200, 0], 'vendeur enregistré');
  r = await api('POST', { op: 'relancer', id });
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.boutique.statut, r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat], ['en_ligne', 'en_cours'], 'Théo lance le déploiement');
  egal([VC.public, VC.deploiements.length], [true, 1], 'projet public créé, un déploiement');
  const index = fichierDeploye('b/lumo/index.html');
  vrai(/Bientôt disponible/.test(index) && /<meta name="robots" content="noindex">/.test(index), 'ventes fermées : la boutique se visite, le bouton dit « bientôt », Google n\'indexe pas encore');
  vrai(VC.deploiements[0].files.some((f) => f.file === 'b/lumo/img/' + b.images[0].sha + '.png'), 'les photos sont du déploiement');
  vrai(VC.deploiements[0].files.some((f) => f.file === 'b/lumo/img/' + gen[0].sha + '.jpg'), 'les photos d\'ambiance aussi');
  vrai(VC.deploiements[0].files.some((f) => /^_c\/f\/youngserif\.woff2$/.test(f.file)), 'les polices de la charte sont servies par la boutique');
  vrai(/<img class="logo-img" src="\/b\/lumo\/marque\/[0-9a-f]{10}-horizontal\.svg"/.test(index) && /rel="icon" type="image\/svg\+xml" href="\/b\/lumo\/marque\/[0-9a-f]{10}-monogramme\.svg"/.test(index) && VC.deploiements[0].files.some((f) => /^b\/lumo\/marque\/[0-9a-f]{10}-horizontal\.svg$/.test(f.file)), 'le logo en en-tête et en icône d\'onglet, ses fichiers déployés');
  vrai(fichierDeploye('b/lumo/guides/' + b.guides[0].slug + '/index.html') !== null && /guides\//.test(fichierDeploye('b/lumo/sitemap.xml')) && /## Guides/.test(fichierDeploye('b/lumo/llms.txt')) && fichierDeploye('b/lumo/flux/google.xml') !== null, 'guides, plan du site, llms.txt et flux Shopping en ligne');
  const vj = JSON.parse(fichierDeploye('vercel.json'));
  vrai(/connect-src 'self' https:\/\/tour\.test/.test(JSON.stringify(vj)) && vj.images.sizes.length > 3, 'la boutique ne parle qu\'à la tour, les images sont optimisées');
  // le suivi voit le déploiement prêt
  r = await api('POST', { op: 'avancer', id });
  egal([r.d.boutique.chaine.find((x) => x.id === 'mise_en_ligne').etat, !!r.d.boutique.en_ligne, r.d.boutique.url], ['fait', true, 'https://comptoir-boutiques.vercel.app/b/lumo/'], 'la boutique est en ligne');
  egal(CLAUDE.appels.slice(debutAppels).map((x) => x.outil), ['fiche_produit', 'fournisseurs', 'etude_marche', 'veille', 'analyse_concurrence', 'voix_client', 'offre', 'plateforme', 'naming', 'charte', 'logos', 'rendus', 'strategie_seo', 'textes', 'guides', 'relecture'], 'seize appels à Claude, un par mission qui écrit ou cherche');
  vrai(r.d.boutique.cout_usd > 0 && r.d.boutique.chaine.filter((x) => !x.bientot && !x.apres && ['mise_en_ligne', 'audit'].indexOf(x.id) < 0).every((x) => x.cout > 0), 'le coût de chaque mission est noté');
  // la croissance, une fois en ligne : Max (Google Ads), Zoé (Meta et TikTok), Margaux (le rapport)
  egal(r.d.boutique.prochaine, 'pub_google', 'la boutique en ligne passe à la croissance');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  const gg = b.dossier.pub_google;
  egal([gg.budget_jour, gg.cpa_cible, gg.groupes[0].titres.length, gg.groupes[0].titres.every((x) => x.length <= 30), gg.accroches.length, gg.rejetes.length], [32, 16.07, 4, true, 2, 1], 'Max : budget et coût par vente fixés par la tour, titres de 30 caractères au plus (un trop long écarté)');
  egal([b.statut, b.etape], ['en_ligne', 'mise_en_ligne'], 'la croissance ne touche pas à la boutique en ligne');
  r = await api('GET', { op: 'export_google', id });
  const csv = r.txt;
  vrai(r.code === 200 && /attachment; filename="google-ads-lumo\.csv"/.test(r.entetes['content-disposition']) && /Campaign,Campaign Type,Budget/.test(csv) && /,Paused,/.test(csv) && /\[?lampe de lecture pince\]?,Exact/.test(csv) && /Negative Phrase/.test(csv) && /utm_source=google/.test(csv), 'le fichier Google Ads Editor : campagne en pause, mots-clés exacts, négatifs, suivi');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.dossier.pub_social.regles.budget_test_jour, /14,99 €/.test(b.dossier.pub_social.regles.monter)], [32, true], 'Zoé : les règles pour couper ou monter viennent de la marge');
  r = await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.dossier.rapport.decisions.length, b.dossier.rapport.plan.length, r.d.boutique.prochaine], [1, 1, null], 'Margaux rend le rapport ; la chaîne est complète');
  // le dossier de marque : un document imprimable avec tout le travail de l'équipe
  r = await api('GET', { op: 'dossier', id });
  const dos = r.d.html;
  vrai(r.code === 200 && ['La synthèse', 'L\'économie de la boutique', 'Le comparatif fournisseurs', 'Le marché et la niche', 'La concurrence', 'La voix du client', 'La plateforme de marque', 'Le nom et la voix', 'La charte graphique', 'Le logo', 'Les photos d\'ambiance', 'Le référencement', 'Google Ads', 'Meta et TikTok', 'Le plan à 30 jours', 'Les sources'].every((x) => dos.indexOf(x.replace(/'/g, '&#39;')) >= 0), 'le dossier a ses seize parties');
  vrai(/Carte de positionnement/.test(dos) && /21,42/.test(dos) && /https:\/\/stockage\.test\/b\/\d+\/marque\//.test(dos) && !/<script>/.test(dos.replace(/<script>alert/g, 'X')) && !/undefined|NaN/.test(dos), 'chiffres, carte, logos ; rien de cassé');

  /* 5. Louis retouche : un texte, le prix, le design ; la boutique en ligne se republie */
  r = await api('POST', { op: 'modifier', id, contenu: [{ champ: 'hero.titre', valeur: 'Lisez tard — sans réveiller personne' }, { champ: '__proto__.x', valeur: 'non' }, { champ: 'faq.constructor', valeur: 'non' }, { champ: 'faq.length', valeur: 'non' }, { champ: 'champ_invente', valeur: 'non' }, { champ: 'puces', valeur: ['Un', 'Deux'] }] });
  egal([r.code, r.d.boutique.contenu.hero.titre, r.d.boutique.contenu.puces], [200, 'Lisez tard, sans réveiller personne', ['Un', 'Deux']], 'un texte retouché, nettoyé (pas de tiret long), un chemin douteux ignoré');
  vrai(!Object.prototype.x && !('champ_invente' in r.d.boutique.contenu) && r.d.boutique.contenu.faq.length === 3, 'rien ne pollue les objets, aucun champ inventé, les listes gardent leur forme');
  r = await api('POST', { op: 'modifier', id, offre: { prix: 34.9, lots: [{ quantite: 1, remise_pct: 0 }, { quantite: 3, remise_pct: 20 }], livraison: { gratuite: false, prix: 3.9, delai_min: 6, delai_max: 4 } } });
  egal([r.d.boutique.offre.prix, r.d.boutique.lots.map((l) => l.total), r.d.boutique.offre.livraison.delai_max], [34.9, [34.9, 82.9], 8], 'prix et lots recalculés, délais remis dans l\'ordre');
  egal([r.d.boutique.offre.economie.unite.prix, r.d.boutique.offre.economie.unite.marge], [34.9, 26.35], 'l\'économie suit le nouveau prix');
  r = await api('POST', { op: 'modifier', id, da: { direction: 'luxe', accent: '#FFFF00' } });
  egal([r.d.boutique.da.direction, r.d.boutique.da.hero, r.d.boutique.da.polices], ['luxe', 'immersif', { titre: 'youngserif', texte: 'albert' }], 'une autre direction, la même vitrine, les polices de la charte gardées');
  r = await api('POST', { op: 'modifier', id, da: { direction: 'inconnue' } });
  egal(r.code, 400, 'direction inconnue refusée');
  const avantDeps = VC.deploiements.length;
  await api('POST', { op: 'avancer', id });
  vrai(VC.deploiements.length > avantDeps, 'les retouches d\'une boutique en ligne se republient');

  /* 6. les ventes : Stripe et vendeur d'abord, puis un vrai parcours d'achat */
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 1, variante: { Couleur: 'Noir' } }] });
  egal([r.code, r.entetes['access-control-allow-origin']], [409, '*'], 'ventes fermées : pas de paiement (et la boutique peut lire la réponse)');
  r = await api('POST', { op: 'ventes', id, ouvrir: true });
  egal(r.code, 409, 'pas de ventes sans clé Stripe');
  r = await api('POST', { op: 'cle_stripe', cle: 'pk_test_123' });
  vrai(r.code === 400 && /clé publique/.test(r.d.erreur), 'la clé publique est reconnue et refusée');
  r = await api('POST', { op: 'cle_stripe', cle: ' sk_test_refusee0123456789 ' });
  egal(r.code, 400, 'une clé que Stripe refuse');
  r = await api('POST', { op: 'cle_stripe', cle: ' sk_test_bonne0123456789abcd\n' });
  egal([r.code, r.d.stripe.mode, r.d.stripe.fin], [200, 'test', 'abcd'], 'clé de test branchée');
  const brute = JSON.stringify((await db.one('hq_createurs', { eq: { id: louis.id } })).secrets);
  vrai(!/sk_test_bonne/.test(brute), 'la clé Stripe est chiffrée en base');
  r = await api('POST', { op: 'ventes', id, ouvrir: true });
  egal([r.code, r.d.boutique.ventes], [200, true], 'ventes ouvertes');
  await api('POST', { op: 'avancer', id });
  vrai(/Boutique en test/.test(fichierDeploye('b/lumo/index.html')), 'la boutique publiée dit qu\'elle est en test');
  vrai(!/content="noindex"/.test(fichierDeploye('b/lumo/index.html')) && /rel="canonical" href="https:\/\/comptoir-boutiques\.vercel\.app\/b\/lumo\/"/.test(fichierDeploye('b/lumo/index.html')) && /content="noindex"/.test(fichierDeploye('b/lumo/merci/index.html')), 'ventes ouvertes : la boutique s\'indexe (sauf merci et suivi)');
  // un client remplit son panier et paie
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 2, qte: 1, variante: { Couleur: 'Crème' } }] });
  egal(r.code, 400, 'un lot qui n\'existe plus : le panier est refusé');
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 1, variante: { Couleur: 'Fuchsia' } }] });
  egal(r.code, 400, 'une couleur inventée est refusée');
  ST.refusBranding = true;
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 2, variante: { Couleur: 'Noir' }, prix: 1, total: 0.01 }] });
  egal(r.code, 200, 'la session de paiement s\'ouvre (sans habillage si Stripe le refuse)');
  vrai(/^https:\/\/checkout\.stripe\.com\//.test(r.d.url), 'le client part sur Stripe');
  const f = ST.params[ST.params.length - 1];
  egal([f['line_items[0][price_data][unit_amount]'], f['line_items[0][quantity]'], f['shipping_options[0][shipping_rate_data][fixed_amount][amount]']], ['3490', '2', '390'], 'les prix viennent de la tour, pas du navigateur');
  egal([f['shipping_address_collection[allowed_countries][0]'], f.success_url, f.cancel_url, f.locale], ['FR', 'https://comptoir-boutiques.vercel.app/b/lumo/merci/?s={CHECKOUT_SESSION_ID}', 'https://comptoir-boutiques.vercel.app/b/lumo/?panier=1', 'fr'], 'pays, retour merci, retour panier, en français');
  egal([f['payment_intent_data[statement_descriptor_suffix]'], f['shipping_options[0][shipping_rate_data][delivery_estimate][minimum][unit]']], ['LUMO', 'business_day'], 'le nom de la boutique sur le relevé, délai en jours ouvrés');
  vrai(!f['branding_settings[button_color]'], 'l\'habillage refusé est retiré, le paiement passe');
  const sid = Array.from(ST.sessions.keys()).pop();
  // pas encore payé
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal(r.code, 402, 'la page merci attend la banque');
  payer(sid, { email: 'Camille@Exemple.fr', nom: 'Camille Martin' });
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal([r.code, r.d.commande.numero, r.d.commande.montant, r.d.commande.email], [200, 'LUM-1001', 73.7, 'Ca•••@Exemple.fr'], 'la commande LUM-1001 (email masqué)');
  r = await client({ op: 'confirmer', boutique: 'lumo', session: sid });
  egal([r.code, await db.count('hq_commandes', {})], [200, 1], 'revenir sur la page merci ne double pas la commande');
  egal(MAILS.length, 1, 'un email de confirmation');
  vrai(MAILS[0].o.subject === 'Commande LUM-1001 confirmée' && /^From: "?Lumo"? <boutiques@novalem\.test>/m.test(MAILS[0].raw) && !/List-Unsubscribe/i.test(MAILS[0].raw), 'au nom de la boutique, sans lien de désinscription');
  vrai(/estim=C3=A9e entre le .* et le /s.test(MAILS[0].raw.replace(/=\r?\n/g, '')), 'une vraie fourchette de livraison');
  vrai(/Reply-To: bonjour@lumo\.test|Reply-To: <bonjour@lumo\.test>/i.test(MAILS[0].raw) === false, 'pas de réponse vers une adresse non réglée');
  r = await client({ op: 'confirmer', boutique: 'lumo', session: 'cs_test_inventee0123456789' });
  egal(r.code, 404, 'une session inventée ne crée rien');
  // le passage régulier relève un paiement que la page merci n'a pas vu
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 3, qte: 1, variante: { Couleur: 'Noir' } }] });
  const sid2 = Array.from(ST.sessions.keys()).pop();
  payer(sid2, { email: 'leo@exemple.fr', nom: 'Léo Petit' });
  r = await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  egal([r.code, r.d.commandes], [200, 1], 'le cron relève le paiement oublié');
  r = await api('GET', { tick: '1' }, { auth: 'Bearer faux', cookie: null });
  egal(r.code, 401, 'le cron demande son secret');
  // suivi et service client
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'lum-1001' });
  egal([r.code, r.d.commande.etapes.filter((x) => x.fait).length], [200, 1], 'le client suit sa commande (email sans casse)');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'autre@exemple.fr', numero: 'LUM-1001' });
  egal(r.code, 404, 'un autre email ne voit rien');
  r = await api('POST', { op: 'commande', commande: 1, statut: 'expediee', suivi: { numero: 'LP123FR', transporteur: 'La Poste', url: 'javascript:alert(1)' } });
  egal([r.code, r.d.email, r.d.commande.suivi.url], [200, 'envoyé', ''], 'expédiée : le client est prévenu, un lien douteux est retiré');
  vrai(/LP123FR/.test(MAILS[MAILS.length - 1].raw), 'l\'email d\'expédition porte le suivi');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'LUM-1001' });
  vrai(r.d.commande.etapes[2].fait && /LP123FR/.test(r.d.commande.etapes[2].detail), 'le suivi montre le numéro du colis');
  r = await client({ op: 'contact', boutique: 'lumo', nom: 'Camille', email: 'camille@exemple.fr', sujet: 'Ma commande', message: 'Bonjour, livrable avant Noël ?', commande: 'LUM-1001' });
  egal(r.code, 200, 'message envoyé au service client');
  r = await client({ op: 'contact', boutique: 'lumo', email: 'robot@spam.fr', message: 'achetez', site: 'http://spam' });
  egal([r.code, await db.count('hq_comptoir_messages', {})], [200, 1], 'le robot croit avoir écrit, rien n\'est gardé');
  r = await api('GET', { op: 'messages' });
  egal([r.d.messages.length, r.d.messages[0].boutique], [1, 'Lumo'], 'Louis lit le message');
  // les essais en rafale
  let dernier;
  for (let i = 0; i < 13; i++) dernier = await client({ op: 'suivi', boutique: 'lumo', email: 'x' + i + '@exemple.fr', numero: 'LUM-1001' }, '66.6.6.6');
  egal(dernier.code, 429, 'deviner des commandes en rafale est bloqué');

  /* 6 bis. « Renoncer au contrat ici » : la déclaration, son accusé de réception, puis le Comptoir */
  const boite = { envoyer: async (raw, o) => { MAILS.push({ raw: raw.toString('utf8'), o }); } };
  const retract = (corps, ip) => client(Object.assign({ op: 'retractation', boutique: 'lumo' }, corps), ip || '92.1.1.1');
  vrai(/Vous changez d'avis \? Vous avez 30 jours après la réception pour vous rétracter, en ligne : https:\/\/comptoir-boutiques\.vercel\.app\/b\/lumo\/retractation\//.test(MAILS[0].o.text), 'l\'email de confirmation donne le lien de rétractation');
  r = await retract({ nom: 'Camille Martin', numero: 'LUM-1001', email: 'camille@exemple.fr' });
  egal(r.code, 400, 'sans « Confirmer la rétractation », rien ne part');
  r = await retract({ nom: ' ', numero: 'LUM-1001', email: 'camille@exemple.fr', confirme: true });
  egal(r.code, 400, 'il faut ses nom et prénom');
  let nMails = MAILS.length;
  r = await retract({ nom: 'Camille Martin', numero: ' lum-1001 ', email: 'Camille@Exemple.fr', message: 'Je garde la lampe crème, je renvoie la noire.', confirme: true });
  egal([r.code, r.d.retractation.numero, r.d.retractation.correspondance, r.d.retractation.accuse, r.d.retractation.email, r.d.retractation.deja], [200, 'LUM-1001', 'commande', 'envoye', 'ca•••@exemple.fr', false], 'la rétractation de Camille : retrouvée, accusé parti, email masqué');
  vrai(/^le .+ à \d{2} h \d{2} \(heure de Paris\)$/.test(r.d.retractation.recue), 'la date et l\'heure de l\'envoi, à l\'heure de Paris');
  const accuse = MAILS.slice(nMails).find((m) => m.o.subject === 'Accusé de réception de votre rétractation (commande LUM-1001)');
  vrai(accuse && accuse.o.to === 'camille@exemple.fr' && accuse.o.transactionnel && /Votre déclaration/.test(accuse.o.text) && /- Nom : Camille Martin/.test(accuse.o.text) && /- Commande : LUM-1001/.test(accuse.o.text) && /je renvoie la noire/.test(accuse.o.text) && /- Envoyée le .+ \(heure de Paris\)/.test(accuse.o.text), 'l\'accusé de réception : le contenu de la déclaration, sa date et son heure');
  vrai(!/[—–]/.test(accuse.o.text) && /adresse de retour/.test(accuse.o.text) && /https:\/\/comptoir-boutiques\.vercel\.app\/b\/lumo\/cgv\//.test(accuse.o.text), 'sans tiret long, avec la suite et les conditions');
  const auVendeur = MAILS.slice(nMails).find((m) => /^Rétractation reçue : LUM-1001/.test(m.o.subject));
  vrai(auVendeur && auVendeur.o.to === 'contact@novalem.test' && /rembourser au plus tard le/i.test(auVendeur.o.text), 'le vendeur est prévenu, avec la date limite du remboursement');
  nMails = MAILS.length;
  r = await retract({ nom: 'Camille Martin', numero: 'LUM-1001', email: 'camille@exemple.fr', confirme: true });
  egal([r.code, r.d.retractation.deja, await db.count('hq_comptoir_retractations', {}), MAILS.length], [200, true, 1, nMails], 'revenir sur la page ne double ni la déclaration ni l\'accusé');
  vrai(/Rétractation reçue en ligne/.test(JSON.stringify((await db.one('hq_commandes', { eq: { numero: 'LUM-1001' } })).journal)), 'le journal de la commande la note');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'LUM-1001' }, '92.1.1.9');
  vrai(r.d.commande.retractation && /heure de Paris/.test(r.d.commande.retractation.recue) && r.d.commande.retractable === false, 'le suivi montre la rétractation reçue');
  // Léo se trompe d'email, un autre tape un numéro qui n'existe pas : gardés « à vérifier », l'accusé part quand même
  r = await retract({ nom: 'Léo Petit', numero: 'LUM-1002', email: 'leo.petit@autre.fr', confirme: true });
  egal([r.code, r.d.retractation.correspondance, r.d.retractation.accuse], [200, 'email_different', 'envoye'], 'un autre email que celui de la commande : à vérifier, accusé envoyé');
  nMails = MAILS.length;
  r = await retract({ nom: 'Promo www.arnaque.example', numero: 'ZZZ 9999 <b> arnaque.example/x', email: 'inconnu@exemple.fr', message: 'Gagnez un iPhone sur https://arnaque.example', confirme: true });
  egal([r.code, r.d.retractation.correspondance], [200, 'introuvable'], 'une commande introuvable : gardée quand même');
  const ri0 = await db.one('hq_comptoir_retractations', { eq: { email: 'inconnu@exemple.fr' } });
  vrai(!/[<>./]/.test(ri0.numero + ri0.nom) && /arnaque\.example/.test(ri0.message), 'nom et numéro nettoyés (ni balise ni lien), le message gardé pour le vendeur');
  const accuseInconnu = MAILS.slice(nMails).find((m) => m.o.to === 'inconnu@exemple.fr');
  vrai(accuseInconnu && !/arnaque\.example|https?:/.test(accuseInconnu.o.text.split('La suite')[0]) && /reçu, la boutique le lit/.test(accuseInconnu.o.text), 'l\'accusé « à vérifier » ne recopie aucun texte libre : la page ne sert pas à écrire à n\'importe qui');
  const nRet = await db.count('hq_comptoir_retractations', {});
  r = await retract({ nom: 'Robot', numero: 'LUM-1001', email: 'robot@spam.fr', site: 'http://spam', confirme: true });
  egal([r.code, await db.count('hq_comptoir_retractations', {})], [200, nRet], 'le robot croit avoir envoyé, rien n\'est gardé');
  // le formulaire ne sert pas à bombarder une boîte : 3 accusés par jour au plus vers une même adresse
  nMails = MAILS.length;
  for (let i = 1; i <= 4; i++) await retract({ nom: 'Cible Spam', numero: 'AAA-000' + i, email: 'cible@exemple.fr', confirme: true }, '92.1.2.' + i);
  egal(MAILS.slice(nMails).filter((m) => m.o.to === 'cible@exemple.fr').length, 3, 'au plus 3 accusés par jour vers une même adresse');
  let rafale;
  for (let i = 0; i < 9; i++) rafale = await retract({ nom: 'X Y', numero: 'LUM-1001', email: 'x@exemple.fr' }, '92.9.9.9');
  egal(rafale.code, 429, 'la rétractation résiste aux rafales');
  // la messagerie en panne : la déclaration est gardée, l'accusé repart au passage régulier
  M.forcer({ envoyer: async () => { throw new Error('SMTP en panne'); } });
  r = await retract({ nom: 'Nina Roux', numero: 'LUM-1003', email: 'nina@exemple.fr', confirme: true }, '92.1.3.1');
  egal([r.code, r.d.retractation.accuse], [200, 'en_cours'], 'messagerie en panne : la déclaration est reçue, l\'accusé suivra');
  M.forcer(boite);
  r = await api('GET', { tick: '1' }, { auth: 'Bearer ' + process.env.CRON_SECRET, cookie: null });
  const nina = await db.one('hq_comptoir_retractations', { eq: { email: 'nina@exemple.fr' } });
  vrai(r.d.accuses === 1 && nina.accuse_envoye_le && !nina.accuse_erreur && MAILS.some((m) => m.o.to === 'nina@exemple.fr'), 'le passage régulier renvoie l\'accusé en souffrance');
  // le Comptoir : les rétractations en tête des commandes, à traiter dans les 14 jours
  r = await api('GET', { op: 'accueil' });
  const nOuvertes = r.d.chiffres.retractations;
  egal(nOuvertes, 8, 'le compteur des rétractations à traiter');
  r = await api('GET', { op: 'commandes' });
  const rc = r.d.retractations.find((x) => x.numero === 'LUM-1001');
  vrai(rc && rc.statut === 'recue' && rc.boutique === 'Lumo' && rc.accuse.envoye_le && Date.parse(rc.rembourser_avant) - Date.parse(rc.recue_le) === 14 * 86400000, 'Louis voit la rétractation de Camille et sa date limite de remboursement');
  egal(r.d.commandes.find((x) => x.numero === 'LUM-1001').retractation.statut, 'recue', 'la commande porte sa rétractation');
  const rl = r.d.retractations.find((x) => x.numero === 'LUM-1002');
  r = await api('POST', { op: 'gerer_retractation', retractation: rl.id, rattacher: 'lum-1002' });
  egal([r.code, r.d.retractation.correspondance, !!r.d.retractation.commande_id], [200, 'commande', true], 'Louis vérifie et rattache la déclaration de Léo à sa commande');
  const ri = (await db.one('hq_comptoir_retractations', { eq: { email: 'inconnu@exemple.fr' } })).id;
  r = await api('POST', { op: 'gerer_retractation', retractation: ri, rattacher: 'LUM-1001' });
  egal(r.code, 409, 'une commande n\'a qu\'une rétractation');
  r = await api('POST', { op: 'gerer_retractation', retractation: ri, rattacher: 'LUM-9999' });
  egal(r.code, 404, 'une commande inconnue ne se rattache pas');
  const premier = (await db.one('hq_comptoir_retractations', { eq: { id: rc.id } })).accuse_envoye_le;
  nMails = MAILS.length;
  r = await api('POST', { op: 'gerer_retractation', retractation: rc.id, renvoyer: true });
  egal([r.code, r.d.accuse, MAILS.length - nMails, r.d.retractation.accuse.envoye_le], [200, 'envoyé', 1, premier], 'l\'accusé renvoyé, la date du premier gardée');
  vrai(/renvoyé/.test(r.d.retractation.journal[0].quoi), 'le renvoi est au journal');
  r = await api('POST', { op: 'commande', commande: (await db.one('hq_commandes', { eq: { numero: 'LUM-1001' } })).id, statut: 'remboursee' });
  egal([r.code, (await db.one('hq_comptoir_retractations', { eq: { id: rc.id } })).statut], [200, 'traitee'], 'rembourser la commande traite sa rétractation');
  r = await api('POST', { op: 'gerer_retractation', retractation: ri, statut: 'traitee' });
  egal([r.code, r.d.retractation.statut], [200, 'traitee'], 'marquer traitée');
  r = await api('POST', { op: 'gerer_retractation', retractation: ri, statut: 'perdue' });
  egal(r.code, 400, 'un statut inventé est refusé');
  r = await api('GET', { op: 'accueil' });
  egal(r.d.chiffres.retractations, nOuvertes - 2, 'le compteur descend');

  /* 6 ter. en pause, la boutique garde ses pages de service ; le code des vitrines change : tout se republie */
  r = await api('POST', { op: 'pause', id, pause: true });
  egal(r.code, 200, 'la boutique se met en pause');
  for (let i = 0; i < 3; i++) await PUB.suivre(db);
  const enPause = fichierDeploye('b/lumo/index.html');
  vrai(/La boutique fait une pause/.test(enPause) && /<a href="\/b\/lumo\/retractation\/">Renoncer au contrat ici<\/a>/.test(enPause), 'en pause : la page le dit et garde « Renoncer au contrat ici »');
  vrai(/Confirmer la rétractation/.test(fichierDeploye('b/lumo/retractation/index.html') || '') && /content="noindex"/.test(fichierDeploye('b/lumo/cgv/index.html') || '') && !fichierDeploye('b/lumo/flux/google.xml') && !fichierDeploye('b/lumo/sitemap.xml') && !fichierDeploye('b/lumo/merci/index.html'), 'ses pages de service restent, hors des moteurs ; plus de flux, de plan du site ni de page merci');
  r = await client({ op: 'suivi', boutique: 'lumo', email: 'camille@exemple.fr', numero: 'LUM-1001' }, '92.1.4.1');
  egal(r.code, 200, 'en pause, le suivi répond toujours');
  r = await client({ op: 'commander', boutique: 'lumo', lignes: [{ lot: 1, qte: 1, variante: { Couleur: 'Noir' } }] }, '92.1.4.2');
  vrai(r.code >= 400, 'mais on ne commande plus');
  r = await api('POST', { op: 'pause', id, pause: false });
  for (let i = 0; i < 3; i++) await PUB.suivre(db);
  vrai(!/La boutique fait une pause/.test(fichierDeploye('b/lumo/index.html')) && !!fichierDeploye('b/lumo/flux/google.xml'), 'la reprise republie la vraie boutique');
  for (let i = 0; i < 4 && (await PUB.lireEtat(db)).en_cours; i++) await PUB.suivre(db);
  const depsV = VC.deploiements.length;
  await PUB.ecrireEtat(db, { signature: 'ancienne-version' });
  await PUB.suivre(db);
  egal([VC.deploiements.length - depsV, (await PUB.lireEtat(db)).en_cours.signature], [1, PUB.SIGNATURE], 'le code des vitrines a changé : les boutiques se republient seules');
  for (let i = 0; i < 3; i++) await PUB.suivre(db);
  egal([VC.deploiements.length - depsV, (await PUB.lireEtat(db)).signature], [1, PUB.SIGNATURE], 'une seule fois');

  /* 7. les portes */
  r = await api('POST', { op: 'modifier', id, offre: { prix: 1 } }, { origine: 'https://ailleurs.test' });
  egal(r.code, 403, 'un autre site ne modifie rien');
  r = await api('POST', { op: 'modifier', id, offre: { prix: 1 } }, { type: 'text/plain' });
  egal(r.code, 403, 'sans JSON, rien ne passe');
  await compte('mila', 'Mila', 'la phrase de passe de mila', true);
  r = await api('POST', { op: 'connexion', identifiant: 'mila', mdp: 'la phrase de passe de mila' }, { cookie: null });
  r = await api('GET', { op: 'accueil' });
  egal(r.code, 403, 'le Comptoir n\'est ouvert qu\'aux comptes choisis');
  await db.update('hq_createurs', { reglages: { budget_jour: 5, comptoir: true } }, { eq: { identifiant: 'mila' } });
  r = await api('GET', { op: 'boutique', id });
  egal(r.code, 404, 'un autre compte ne voit pas les boutiques de Louis');
  r = await api('POST', { op: 'commande', commande: 1, statut: 'remboursee' });
  egal(r.code, 404, 'ni ses commandes');
  r = await api('POST', { op: 'gerer_retractation', retractation: 1, statut: 'traitee' });
  egal(r.code, 404, 'ni les rétractations de ses clients');
  r = await api('GET', { op: 'commandes' });
  egal([r.code, r.d.retractations.length], [200, 0], 'sa liste de rétractations est vide');
  r = await api('GET', { op: 'accueil' });
  egal([r.code, r.d.stripe.branche], [200, false], 'son propre Comptoir, sans la clé Stripe de la tour');
  r = await api('POST', { op: 'connexion', identifiant: 'louis', mdp: 'une phrase de passe assez longue' }, { cookie: null });

  /* 8. refaire une étape d'une boutique en ligne : elle reste visible, puis se met à jour */
  CLAUDE.bloque = false;
  r = await api('POST', { op: 'refaire', id, etape: 'textes' });
  egal([r.d.boutique.statut, r.d.boutique.etape], ['fabrication', 'textes'], 'Basile recommence');
  const nAvant = VC.deploiements.length;
  await PUB.publier(db, { raison: 'test' });
  vrai(VC.deploiements[nAvant].files.some((x) => x.file === 'b/lumo/index.html'), 'pendant ce temps, la boutique reste en ligne (fichiers repris)');
  await PUB.suivre(db);
  vrai(!r.d.boutique.dossier.pub_google && !r.d.boutique.dossier.audit && r.d.boutique.dossier.mots_cles, 'refaire efface le travail des missions d\'après (pas celui d\'avant)');
  for (let i = 0; i < 9; i++) await api('POST', { op: 'avancer', id });
  b = await db.one('hq_boutiques', { eq: { id } });
  egal([b.statut, b.chaine.mise_en_ligne.etat, b.chaine.pub_google.etat, b.chaine.rapport.etat], ['en_ligne', 'fait', 'fait', 'fait'], 'la nouvelle version est en ligne, la croissance refaite');
  // une mission de croissance se refait seule, la boutique reste en ligne
  r = await api('POST', { op: 'refaire', id, etape: 'pub_social' });
  egal([r.d.boutique.statut, r.d.boutique.prochaine, r.d.boutique.chaine.find((x) => x.id === 'pub_google').etat], ['en_ligne', 'pub_social', 'fait'], 'Zoé recommence, la boutique reste en ligne');
  // le choix d'un autre logo : la boutique se republie avec lui
  const depsAvant = VC.deploiements.length;
  r = await api('POST', { op: 'logo_choisir', id, index: 2 });
  egal([r.code, r.d.boutique.identite.choisi], [200, 2], 'un autre logo choisi');
  for (let i = 0; i < 3; i++) await api('POST', { op: 'avancer', id });
  vrai(VC.deploiements.length > depsAvant && /-mot\.svg"/.test(fichierDeploye('b/lumo/index.html')), 'le logo typographique est en ligne');
  r = await api('POST', { op: 'logo_choisir', id, index: 9 });
  egal(r.code, 400, 'un logo qui n\'existe pas est refusé');

  /* 8 bis. l'audience, sans cookie : la boutique compte ses vues, ses paniers et ses paiements commencés */
  await client({ op: 'vu', boutique: 'lumo', ev: 'vue', page: 'accueil', src: 'www.google.com' }, '91.1.1.1');
  await client({ op: 'vu', boutique: 'lumo', ev: 'vue', page: 'guides/' + b.guides[0].slug, src: 'tiktok_ads' }, '91.1.1.2');
  await client({ op: 'vu', boutique: 'lumo', ev: 'panier' }, '91.1.1.1');
  r = await client({ op: 'vu', boutique: 'inconnue', ev: 'vue' }, '91.1.1.3');
  egal(r.code, 204, 'le compteur répond vide, toujours');
  r = await api('GET', { op: 'stats', id });
  const cpt = r.d.jours[0].compteurs;
  egal([cpt.vues, cpt['src:google'], cpt['src:tiktok_ads'], cpt.paniers, cpt['page:accueil']], [2, 1, 1, 1, 1], 'vues, sources, paniers, par jour');
  vrai(!JSON.stringify(db.tables.hq_comptoir_stats).match(/91\.1\.1/), 'aucune adresse gardée dans les compteurs');

  /* 8 ter. la ville de la tour : le Comptoir a son bâtiment et ses vingt-quatre agents */
  const VI = require('../lib/comptoir/ville');
  const vi = await VI.etat(db);
  egal([vi.company.id, vi.agents.length, vi.agents.filter((a) => a.kind === 'attente').map((a) => a.name)], ['comptoir', 24, ['Kenza', 'Yann', 'Alma']], 'le Comptoir dans la ville : 24 agents, les trois à venir en fantômes');
  egal([vi.resume.en_ligne, vi.agents.find((a) => a.id === 'cpt_margaux').parent_id, vi.agents.find((a) => a.id === 'cpt_basile').parent_id], [1, 'pdg', 'cpt_sofia'], 'les chiffres réels, la hiérarchie par pôle');
  b = await db.one('hq_boutiques', { eq: { id } });
  b.chaine.pub_social = { etat: 'en_cours', depuis: new Date().toISOString() };
  await db.update('hq_boutiques', { chaine: b.chaine }, { eq: { id } });
  const vi2 = await VI.etat(db);
  const zoe = vi2.agents.find((a) => a.id === 'cpt_zoe');
  egal([zoe.status, zoe.boutique, /Lumo/.test(zoe.current_task)], ['working', id, true], 'un agent au travail dans la ville quand sa mission tourne');
  b.chaine.pub_social = { etat: 'attente' }; await db.update('hq_boutiques', { chaine: b.chaine }, { eq: { id } });
  const W0 = require('../lib/world');
  const fi = await W0.ficheAgent('cpt_victor');
  vrai(fi && fi.comptoir && /concurrents/.test(fi.agent.mission), 'la fiche d\'un agent du Comptoir s\'ouvre dans la tour');

  /* 9. un produit contrefait s'arrête chez Nils */
  CLAUDE.contrefacon = true;
  r = await api('POST', { op: 'creer', lien: 'https://fr.aliexpress.com/item/2.html' });
  const id2 = r.d.boutique.id;
  r = await api('POST', { op: 'avancer', id: id2 });
  egal(r.d.boutique.chaine[0].etat, 'bloque', 'Nils bloque une réplique de marque');
  CLAUDE.contrefacon = false;
  r = await api('POST', { op: 'archiver', id: id2 });
  egal((await db.one('hq_boutiques', { eq: { id: id2 } })).statut, 'archivee', 'archivée');

  console.log('Comptoir : ' + OK + ' vérifications passées.');
})().catch((e) => { console.error(e); process.exit(1); });
