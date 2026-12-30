// Le Comptoir : la page de la machine à boutiques (l'API : api/comptoir.js). Une boutique se fabrique sous les yeux,
// étape par étape (la page fait avancer la chaîne tant qu'elle est ouverte ; le passage régulier de la tour s'en charge
// le reste du temps), avec son aperçu à côté et tout ce qui se règle à la main : textes, prix, design, photos,
// réglages de vente. Puis les commandes, les messages des clients, l'identité du vendeur et Stripe.
(function () {
  'use strict';
  const API = '/api/comptoir';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
  const eur = (x) => EUR.format(Number(x) || 0).replace(/\u202f/g, ' ');
  const usd = (x) => (Math.round((Number(x) || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' $';
  const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const jour = (d) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const quand = (d) => { const x = new Date(d); return x.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', ' + x.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }); };
  const arrondi = (x) => Math.round(Number(x) * 100) / 100;

  const S = {
    etat: null, d: null, vue: 'accueil', sel: null, tb: null, tbEtape: null, cat: null, gammes: null, b: null, onglet: 'dossier', sale: false,
    apercu: { page: 'accueil', appareil: matchMedia('(max-width: 820px)').matches ? 'mobile' : 'ordi', signature: null, html: false },
    pompe: null, veille: null, commandes: null, messages: null, cmd: null, photos: [], creation: false
  };

  /* ── parler à la tour ── */
  async function lire(op, p) {
    const q = new URLSearchParams(Object.assign({ op }, p || {}));
    const r = await fetch(API + '?' + q.toString(), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && d.connexion) { S.etat = { connecte: false }; rendre(); throw new Error(d.erreur || 'Connecte-toi.'); }
    if (!r.ok) throw new Error(d.erreur || 'Le Comptoir ne répond pas (' + r.status + ').');
    return d;
  }
  async function agir(op, corps) {
    const r = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ op }, corps || {})) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && d.connexion) { S.etat = { connecte: false }; rendre(); throw new Error(d.erreur || 'Connecte-toi.'); }
    if (!r.ok) throw new Error(d.erreur || 'Le Comptoir ne répond pas (' + r.status + ').');
    return d;
  }
  function toast(texte, type) {
    const z = $('#toasts');
    if (!z || !texte) return;
    const t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.textContent = texte;
    z.appendChild(t);
    setTimeout(() => { t.classList.add('part'); setTimeout(() => t.remove(), 300); }, type === 'ko' ? 7000 : 4000);
  }
  // une petite fenêtre de confirmation (pas de boîte du navigateur)
  function confirmer(titre, texte, bouton, danger, extrait) {
    return new Promise((ok) => {
      const m = document.createElement('div');
      m.className = 'modale';
      m.innerHTML = '<div class="modale-carte' + (extrait ? ' large' : '') + '" role="dialog" aria-modal="true"><h3>' + esc(titre) + '</h3><p>' + esc(texte) + '</p>' + (extrait ? '<pre class="modale-extrait" tabindex="0">' + esc(extrait) + '</pre>' : '') + '<div class="modale-actions"><button class="btn" data-r="non">Annuler</button><button class="btn ' + (danger ? 'rouge' : 'noir') + '" data-r="oui">' + esc(bouton) + '</button></div></div>';
      document.body.appendChild(m);
      const fin = (v) => { m.remove(); document.removeEventListener('keydown', clavier); ok(v); };
      const clavier = (e) => { if (e.key === 'Escape') fin(false); };
      document.addEventListener('keydown', clavier);
      m.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) fin(b.dataset.r === 'oui'); else if (e.target === m) fin(false); });
      $('[data-r="oui"]', m).focus();
    });
  }

  /* ── démarrage et navigation (#/, #/b/12, #/nouvelle, #/commandes, #/messages, #/reglages) ── */
  async function demarrer() {
    try { S.etat = await lire('etat'); } catch (e) { S.etat = { connecte: false, erreur: e.message }; }
    if (S.etat.connecte && S.etat.ouvert) await charger();
    const retour = S.etat.connecte && S.etat.ouvert ? retourLiaison() : null;
    rendre();
    if (retour) finirLiaison(retour);
  }
  // Louis revient de la page où il a relié un compte chez WoopSocial : l'adresse porte ?status=…&platform=… (jamais
  // de jeton). Ces paramètres ne servent qu'une fois : l'adresse est nettoyée, et on rouvre la boutique d'où il est
  // parti (gardée dans cet onglet du navigateur), sur ses réseaux.
  function retourLiaison() {
    let q; try { q = new URLSearchParams(location.search); } catch (x) { return null; }
    const st = q.get('status');
    if ((st !== 'success' && st !== 'error') || !q.get('platform')) return null;
    let garde = null;
    try { garde = JSON.parse(sessionStorage.getItem('cpt_liaison') || 'null'); sessionStorage.removeItem('cpt_liaison'); } catch (x) { garde = null; }
    const ok = !!garde && Number.isInteger(garde.id) && Date.now() - Number(garde.t) < 3600000 && S.d.boutiques.some((b) => b.id === garde.id);
    history.replaceState(null, '', location.pathname + (ok ? '#/b/' + garde.id : location.hash));
    if (ok) S.onglet = 'reseaux';
    return { reussi: st === 'success', id: ok ? garde.id : null, reseau: ok ? String(garde.reseau || '') : null };
  }
  async function finirLiaison(x) {
    if (!x.reussi) { toast('WoopSocial n\'a pas relié ce compte. Tu peux réessayer depuis l\'onglet Réseaux (son offre gratuite relie 2 comptes en tout).', 'ko'); return; }
    if (!x.id) { toast('Compte relié chez WoopSocial. Ouvre l\'onglet Réseaux de ta boutique, puis « Actualiser ».', 'ok'); return; }
    try {
      const r = await agir('reseaux_retour', { id: x.id, reseau: x.reseau });
      // La boutique s'ouvre en même temps (sa première lecture a pu partir avant que le compte soit relu) : on attend
      // qu'elle soit affichée, puis on la relit, pour que l'écran montre bien le compte relié.
      for (let k = 0; k < 60 && S.sel === x.id && !(S.b && S.b.id === x.id); k++) await new Promise((ok) => setTimeout(ok, 150));
      if (S.sel === x.id) { const frais = await lire('boutique', { id: x.id }); if (S.sel === x.id) appliquer(frais.boutique, true); }
      toast(r.relie ? (RX_COURT[x.reseau] || 'Le compte') + ' est relié, et coché pour cette boutique.' : 'Liaison faite chez WoopSocial. Si le compte n\'apparaît pas, clique « Actualiser ».', 'ok');
    } catch (e) { toast(e.message, 'ko'); }
  }
  async function charger() { S.d = await lire('accueil'); }
  function route() {
    const h = location.hash.replace(/^#\/?/, '').split('?')[0];
    const m = h.match(/^b\/(\d+)/);
    fermerMenu();
    if (m) { S.vue = 'boutiques'; choisir(Number(m[1])); }
    else if (h === 'nouvelle') { S.vue = 'boutiques'; choisir('nouvelle'); }
    else if (['commandes', 'messages', 'reglages', 'radar', 'pilotage', 'catalogue', 'sites'].indexOf(h) >= 0) { S.vue = h; S.sel = null; arreterPompe(); rendreVue(); }
    else { S.vue = 'accueil'; S.sel = null; arreterPompe(); rendreVue(); }
    marquerMenu();
  }
  function marquerMenu() {
    const actif = S.vue === 'boutiques' ? 'sites' : S.vue;
    $$('[data-vue]').forEach((a) => { if (a.matches('.menu-lien, .onglet-bas')) { const oui = a.dataset.vue === actif; a.classList.toggle('actif', oui); if (oui) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); } });
    majTitre();
  }
  window.addEventListener('hashchange', () => { if (S.etat && S.etat.ouvert) route(); });

  function rendre() {
    const app = $('#app');
    if (!S.etat || !S.etat.connecte) { app.innerHTML = vueConnexion(); return; }
    if (!S.etat.ouvert) { app.innerHTML = '<div class="plein-centre"><div class="carte-seule"><div class="logo"><span class="logo-signe" aria-hidden="true"></span>Le Comptoir</div><p>Le Comptoir n\'est pas ouvert sur ce compte. Demande à Louis.</p><button class="btn" data-action="deconnexion">Changer de compte</button></div></div>'; return; }
    app.innerHTML = coquille();
    route();
  }

  /* ── la porte ── */
  function vueConnexion() {
    return '<div class="plein-centre"><form class="carte-seule" data-form="connexion" novalidate><div class="logo"><span class="logo-signe" aria-hidden="true"></span>Le Comptoir</div>' +
      '<p class="doux">La machine à boutiques de la tour. Connecte-toi avec ton compte du studio.</p>' +
      '<label class="champ"><span>Identifiant</span><input name="identifiant" autocomplete="username" required></label>' +
      '<label class="champ"><span>Mot de passe</span><input name="mdp" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn noir grand" type="submit">Entrer</button><p class="erreur" hidden></p></form></div>';
  }

  /* ── la coquille : le rail à gauche, la barre en haut, les onglets en bas sur un téléphone ── */
  function railHtml() {
    const d = S.d, c = d.chiffres;
    const reste = d.pret ? d.pret.reste : (d.vendeur_manque.length || !d.stripe.branche ? 1 : 0);
    const nb = (n, cls, titre) => (n ? '<span class="compte' + (cls ? ' ' + cls : '') + '"' + (titre ? ' title="' + esc(titre) + '"' : '') + '>' + n + '</span>' : '');
    const lien = (vue, href, icone, nom, extra) => '<a class="menu-lien" href="' + href + '" data-vue="' + vue + '">' + ic(icone) + '<span class="menu-nom">' + nom + '</span>' + (extra || '') + '</a>';
    return '<a class="marque" href="#/" aria-label="Le Comptoir, accueil"><span class="logo-signe" aria-hidden="true"></span><span>Le Comptoir</span></a>' +
      '<nav class="menu" aria-label="Sections">' + lien('accueil', '#/', 'accueil', 'Accueil') +
      '<p class="menu-titre">Vendre</p>' + lien('catalogue', '#/catalogue', 'catalogue', 'Catalogue', d.moi.selection ? '<span class="compte discret" title="Produits gardés dans ta sélection">' + d.moi.selection + '</span>' : '') +
      lien('sites', '#/sites', 'sites', 'Sites', d.boutiques.length ? '<span class="compte discret">' + d.boutiques.length + '</span>' : '') + lien('radar', '#/radar', 'radar', 'Tendances') +
      '<p class="menu-titre">Suivre</p>' + lien('commandes', '#/commandes', 'commandes', 'Commandes', nb(c.a_preparer, '', 'Commandes à préparer') + nb(c.retractations, 'rouge', 'Rétractations à traiter')) +
      lien('messages', '#/messages', 'messages', 'Service client', nb(c.messages, '', 'Messages à traiter')) + lien('pilotage', '#/pilotage', 'chiffres', 'Chiffres') + '</nav>' +
      '<div class="rail-bas">' + lien('reglages', '#/reglages', 'reglages', 'Réglages', nb(reste, 'rouge', reste > 1 ? reste + ' points à régler avant de vendre' : 'Un point à régler avant de vendre')) +
      '<a class="pouls" href="#/pilotage" title="L\'état de la chaîne qui fait tourner tes sites">' + poulsHtml() + '</a>' +
      '<div class="rail-compte"><span class="rail-avatar" aria-hidden="true">' + esc(String(d.moi.prenom || '?').charAt(0).toUpperCase()) + '</span><span class="ellipse rail-prenom">' + esc(d.moi.prenom || '') + '</span>' +
      '<button class="btn fantome icone" data-action="theme" title="' + (themeNuit() ? 'Passer au jour' : 'Passer à la nuit') + '" aria-label="' + (themeNuit() ? 'Passer au jour' : 'Passer à la nuit') + '">' + ic(themeNuit() ? 'soleil' : 'lune') + '</button>' +
      '<button class="btn fantome icone" data-action="deconnexion" title="Se déconnecter" aria-label="Se déconnecter">' + ic('sortir') + '</button></div>' +
      '<a class="rail-tour" href="/">' + ic('tour') + 'Retour à la tour</a></div>';
  }
  function coquille() {
    const onglet = (vue, href, icone, nom) => '<a class="onglet-bas" href="' + href + '" data-vue="' + vue + '">' + ic(icone) + '<span>' + nom + '</span></a>';
    return '<div class="coque"><aside class="rail" id="rail" aria-label="Le Comptoir">' + railHtml() + '</aside><div class="voile-rail" data-action="menu-fermer" aria-hidden="true"></div>' +
      '<div class="salle"><header class="barre"><button class="btn fantome icone bouton-menu" data-action="menu" aria-label="Ouvrir le menu">' + ic('menu') + '</button><div class="barre-titre" id="barre-titre"></div>' +
      '<a class="btn noir barre-nouveau" href="#/catalogue">' + ic('plus') + '<span>Nouveau site</span></a></header><main id="vue"></main></div>' +
      '<nav class="onglets-bas" aria-label="Sections principales">' + onglet('accueil', '#/', 'accueil', 'Accueil') + onglet('catalogue', '#/catalogue', 'catalogue', 'Catalogue') + onglet('sites', '#/sites', 'sites', 'Sites') + onglet('commandes', '#/commandes', 'commandes', 'Commandes') +
      '<button type="button" class="onglet-bas" data-action="menu">' + ic('menu') + '<span>Menu</span></button></nav></div>';
  }
  function majCoquille() { const r = $('#rail'); if (r && S.d) { r.innerHTML = railHtml(); marquerMenu(); } }

  function rendreVue() {
    const v = $('#vue');
    if (!v) return;
    v.scrollTop = 0; window.scrollTo(0, 0);
    majTitre();
    if (S.vue === 'commandes') { v.innerHTML = '<div class="page"><div class="page-tete"><h1>Commandes</h1><p class="doux">Les paiements reçus sur toutes les boutiques. Marque l\'expédition avec le suivi : le client reçoit l\'email.</p></div><div id="retractations" hidden></div><div id="commandes" class="carte-blanche"><div class="chargement">Chargement…</div></div></div><aside id="tiroir" class="tiroir" hidden></aside>'; chargerCommandes(); return; }
    if (S.vue === 'messages') { v.innerHTML = '<div class="page"><div class="page-tete"><h1>Messages</h1><p class="doux">Le service client de tes boutiques. Alma lit chaque message, retrouve la commande et prépare la réponse avec les faits sous les yeux : tu relis, tu envoies.</p></div><div id="messages" class="carte-blanche"><div class="chargement">Chargement…</div></div></div>'; S.filOuvert = null; S.fil = null; chargerMessages(); return; }
    if (S.vue === 'pilotage') { v.innerHTML = '<div class="page"><div class="page-tete"><h1>Pilotage</h1><p class="doux">Les vrais chiffres de tes boutiques : ce que les clients ont payé, ce que le fournisseur et le paiement ont coûté, la pub que tu notes. Et ce qui t\'attend aujourd\'hui.</p></div><div id="pilotage" class="pilotage"><div class="chargement">Chargement…</div></div></div>'; chargerPilotage(); return; }
    if (S.vue === 'reglages') { v.innerHTML = vueReglages(); return; }
    if (S.vue === 'radar') { v.innerHTML = vueRadar(); chargerRadar(); return; }
    if (S.vue === 'accueil') { v.innerHTML = vueAccueil(); if (S.tb) rendreTableau(); chargerTableau(); return; }
    if (S.vue === 'catalogue') { v.innerHTML = vueCatalogue(); if (S.cat.d) rendreCatalogue(); chargerCatalogue(true); return; }
    if (S.vue === 'sites') { v.innerHTML = vueSites(); if (!S.tb) chargerTableau().then(() => { if (S.vue === 'sites' && S.tb) $('#vue').innerHTML = vueSites(); }); return; }
    v.innerHTML = '<div class="atelier"><section class="detail" id="detail"></section></div>';
    majDetail();
  }

  /* ── la liste des boutiques ── */
  const STATUT_CLASSE = { fabrication: 'jaune', prete: 'bleu', en_ligne: 'vert', pause: 'gris', archivee: 'gris' };
  function majListe() {
    const z = $('#liste');
    if (!z) return;
    const bs = S.d.boutiques;
    z.innerHTML = '<div class="liste-tete"><h2>Boutiques</h2><span class="doux">' + bs.length + '</span></div>' +
      (bs.length ? bs.map((b) => {
        const actif = S.sel === b.id;
        const prog = b.statut === 'fabrication' ? '<div class="progression" aria-label="' + b.avancement.faites + ' étapes sur ' + b.avancement.total + '"><i style="width:' + Math.round((b.avancement.faites / b.avancement.total) * 100) + '%"></i></div>' : '';
        const fond = b.couleurs ? b.couleurs.fond : 'var(--surface-2)';
        return '<a class="carte-b' + (actif ? ' actif' : '') + '" href="#/b/' + b.id + '"' + (actif ? ' aria-current="page"' : '') + '>' +
          '<span class="vignette" style="background:' + esc(fond) + '">' + (b.image_url ? '<img src="' + esc(b.image_url) + '" alt="" loading="lazy">' : '') + (b.couleurs ? '<i style="background:' + esc(b.couleurs.accent) + '"></i>' : '') + '</span>' +
          '<span class="carte-infos"><strong>' + esc(b.nom || 'Nouvelle boutique') + '</strong><span class="doux ellipse">' + esc(b.genre === 'maison' ? 'Maison · ' + (b.secteur || 'boutique de secteur') : b.maison_id ? 'Dans ' + ((S.d.boutiques.find((x) => x.id === b.maison_id) || {}).nom || 'sa maison') + (b.produit_nom ? ' · ' + b.produit_nom : '') : b.produit_nom || 'L\'équipe lit le produit…') + '</span>' +
          '<span class="carte-pied"><span class="pill ' + (STATUT_CLASSE[b.statut] || '') + '">' + esc(b.statut_nom) + '</span>' + (b.prix ? '<span class="mono">' + eur(b.prix) + '</span>' : '') + (b.statut === 'en_ligne' ? '<span class="pill ' + (b.ventes ? 'vert-plein' : 'contour') + '">' + (b.ventes ? 'Ventes ouvertes' : 'Ventes fermées') + '</span>' : '') + '</span></span>' + prog + '</a>';
      }).join('') : '<p class="vide-liste doux">Aucune boutique pour l\'instant. La première se lance à droite.</p>');
  }

  async function choisir(id, remplace) {
    if (remplace && id !== 'nouvelle' && location.hash !== '#/b/' + id) { history.replaceState(null, '', '#/b/' + id); }
    const change = S.sel !== id;
    S.sel = id;
    if (!$('#detail')) rendreVue();
    if (change) { arreterPompe(); S.b = null; S.sale = false; S.apercu.signature = null; S.apercu.page = 'accueil'; }
    majListe();
    if (id === 'nouvelle') { majDetail(); return; }
    if (change || !S.b) $('#detail').innerHTML = '<div class="chargement">Chargement…</div>';
    try {
      const r = await lire('boutique', { id });
      if (S.sel !== id) return;
      appliquer(r.boutique, true);
      demarrerSuivi();
    } catch (e) { if (S.sel === id) $('#detail').innerHTML = '<div class="vide"><p>' + esc(e.message) + '</p><a class="btn" href="#/">Revenir</a></div>'; }
  }

  /* ── une nouvelle boutique ── */
  function vueNouvelle() {
    const m = S.d.moi;
    const sansCle = !m.claude;
    return '<div class="nouvelle"><div class="nouvelle-form"><p class="surtitre">Nouvelle boutique</p><h1>Un produit entre, une boutique sort.</h1>' +
      '<p class="doux sous">Colle le lien d\'un produit et/ou dépose ses photos. L\'équipe s\'occupe du reste, étape par étape, sous tes yeux : la fiche, le prix, la marque, le design, les textes, la relecture, la mise en ligne.</p>' +
      (sansCle ? '<div class="alerte rouge">Ta clé Claude n\'est pas branchée : l\'équipe en a besoin. <a href="/studio" target="_blank" rel="noopener">Studio, Réglages, Connexions</a>.</div>' : '') +
      '<form data-form="creer" novalidate>' +
      '<label class="champ"><span>Lien du produit</span><input name="lien" type="url" inputmode="url" placeholder="https://fr.aliexpress.com/item/…" autocomplete="off"><small>AliExpress, Amazon, une boutique Shopify, la page d\'un fournisseur.</small></label>' +
      '<div class="champ"><span>Photos <em>facultatif</em></span><label class="depot" tabindex="0" data-depot><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-fichiers><strong>Dépose tes photos ici</strong><span class="doux"> ou clique pour les choisir</span><small>JPEG, PNG ou WebP, 12 au plus. Tes photos passent avant celles de la page.</small></label><div class="vignettes" data-vignettes>' + vignettesDepot() + '</div></div>' +
      '<label class="champ"><span>Consignes pour l\'équipe <em>facultatif</em></span><textarea name="notes" rows="3" maxlength="1500" placeholder="Ex. vise les jeunes parents, prix autour de 39 €, stock en Europe (livré en 5 jours)."></textarea></label>' +
      '<button class="btn noir grand" type="submit"' + (S.creation ? ' disabled' : '') + '>' + (S.creation ? 'Lancement…' : 'Lancer l\'équipe') + '</button>' +
      '<p class="note doux">Le coût de chaque étape s\'affiche (sur ta clé Claude, dans ton budget du jour : ' + usd(m.budget_jour) + '). La boutique se publie à la fin, ventes fermées : tu ouvres le paiement quand tout te va.</p></form>' +
      '<section class="maison-nouvelle" aria-labelledby="maison-nouvelle-titre"><p class="surtitre">Ou une boutique de secteur</p><h2 id="maison-nouvelle-titre">Plusieurs produits, une seule marque.</h2>' +
      '<p class="doux sous">Donne un secteur. Nils cherche dans le catalogue de ton fournisseur les produits qui vont ensemble (le produit phare, ce qui l\'accompagne, ce qui remplit le panier), les chiffre et les classe par potentiel. Tu coches ceux que tu gardes : chacun devient une page de la maison, avec un panier commun.</p>' +
      '<form data-form="maison" novalidate><label class="champ"><span>Le secteur</span><input name="secteur" type="text" maxlength="80" placeholder="Ex. poêles et cheminées au bioéthanol" autocomplete="off" required></label>' +
      '<fieldset class="champ gammes-choix"><legend>La gamme</legend><div class="segment">' + [['petit', 'Petit prix'], ['classique', 'Classique'], ['premium', 'Premium'], ['prestige', 'Très haut de gamme']].map(([v, n]) => '<label><input type="radio" name="gamme" value="' + v + '"' + (v === 'classique' ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div></fieldset>' +
      '<fieldset class="champ gammes-choix"><legend>Combien de pièces</legend><div class="segment">' + [8, 12, 16, 20].map((n) => '<label><input type="radio" name="pieces" value="' + n + '"' + (n === 12 ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div><small>Nils en propose quelques-unes de plus, classées par potentiel : tu gardes celles que tu veux.</small></fieldset>' +
      '<fieldset class="champ gammes-choix"><legend>La direction artistique</legend><div class="segment">' + [['auto', 'L\'équipe choisit'], ['architecture', 'Architecture']].map(([v, n]) => '<label><input type="radio" name="style" value="' + v + '"' + (v === 'auto' ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div><small>Architecture : le site d\'un studio, blanc de galerie et noir de plan, très grands titres, un index des pièces. Pour le mobilier et les luminaires de designer.</small></fieldset>' +
      '<label class="champ"><span>Consignes <em>facultatif</em></span><textarea name="notes" rows="2" maxlength="900" placeholder="Ex. un style chaleureux et naturel, pas de produits à moins de 20 €."></textarea></label>' +
      '<button class="btn grand" type="submit"' + (S.creation ? ' disabled' : '') + '>Composer la maison</button>' +
      '<p class="note doux">Rien n\'est acheté. Nils lit le catalogue (une recherche sur ta clé CJ) et choisit avec Claude, quelques centimes sur ta clé ; tu valides avant que les produits partent en fabrication.</p></form></section>' +
      '<section class="import-nouvelle" aria-labelledby="import-titre"><h2 id="import-titre">Importer une boutique exportée</h2><p class="doux sous">Le .zip que le bouton Exporter d\'une boutique a produit : elle revient avec tout le travail de l\'équipe et ses photos, sous une nouvelle adresse, pas en ligne, ventes fermées. Chaque fichier est vérifié à l\'arrivée.</p>' +
      '<div class="video-actions"><button type="button" class="btn" data-action="import-choisir">Choisir le fichier .zip</button><input type="file" accept=".zip,application/zip" hidden data-import-zip><span class="petit doux" data-import-etat aria-live="polite"></span></div></section></div>' +
      '<aside class="equipe-carte"><h3>L\'équipe</h3><ol class="equipe-liste">' + S.d.etapes.map((e) => {
        const a = S.d.equipe[e.agent];
        return '<li class="' + (e.bientot ? 'bientot' : '') + '"><span class="avatar" style="--c:' + esc(a.couleur) + '">' + esc(a.prenom[0]) + '</span><span><strong>' + esc(a.prenom) + '</strong> <span class="doux">' + esc(a.metier) + '</span><br><span class="petit">' + esc(e.fait) + '</span></span>' + (e.bientot ? '<span class="pill contour">Mission suivante</span>' : '') + '</li>';
      }).join('') + '</ol></aside>' + blocTrio() + '</div>';
  }
  function vignettesDepot() { return S.photos.map((p, i) => '<span class="vignette-depot"><img src="' + esc(p.url) + '" alt=""><button type="button" data-action="retirer-photo" data-i="' + i + '" aria-label="Retirer cette photo">×</button></span>').join(''); }
  function ajouterFichiers(liste) {
    const ok = Array.from(liste || []).filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
    if (ok.length < (liste || []).length) toast('Seules les photos JPEG, PNG ou WebP sont prises.', 'ko');
    ok.slice(0, 12 - S.photos.length).forEach((f) => S.photos.push({ f, url: URL.createObjectURL(f) }));
    const z = $('[data-vignettes]'); if (z) z.innerHTML = vignettesDepot();
  }
  // une photo prête à envoyer : en JPEG, 2 400 px au plus, fond blanc sous la transparence
  function preparerPhoto(fichier) {
    return new Promise((ok, ko) => {
      const url = URL.createObjectURL(fichier), img = new Image();
      img.onload = () => {
        const k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? ok(b) : ko(new Error(fichier.name + ' : photo illisible'))), 'image/jpeg', 0.9);
      };
      img.onerror = () => { URL.revokeObjectURL(url); ko(new Error(fichier.name + ' : ce format ne s\'ouvre pas ici')); };
      img.src = url;
    });
  }
  async function envoyerPhotos(id, fichiers) {
    if (!fichiers.length) return null;
    const r = await agir('lien_envoi', { id, n: fichiers.length });
    const faits = [];
    for (let i = 0; i < fichiers.length; i++) {
      try {
        const blob = await preparerPhoto(fichiers[i]);
        const e = r.envois[i];
        const x = await fetch(e.url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: blob });
        if (!x.ok) throw new Error('envoi refusé (' + x.status + ')');
        faits.push(e.chemin);
      } catch (err) { toast(err.message, 'ko'); }
    }
    return faits.length ? agir('photos', { id, chemins: faits }) : null;
  }
  async function creer(form) {
    if (S.creation) return;
    const lien = form.lien.value.trim(), notes = form.notes.value.trim();
    if (!lien && !S.photos.length && notes.length < 8) { toast('Donne au moins un lien, des photos ou une description.', 'ko'); return; }
    if (lien && !/^https?:\/\/\S{4,}$/i.test(lien)) { toast('Ce lien ne ressemble pas à une adresse (https://…).', 'ko'); return; }
    S.creation = true; majDetail();
    try {
      const r = await agir('creer', { lien, notes, photos: S.photos.length > 0 });
      const id = r.boutique.id;
      if (S.photos.length) await envoyerPhotos(id, S.photos.map((p) => p.f));
      S.photos.forEach((p) => URL.revokeObjectURL(p.url)); S.photos = [];
      S.creation = false;
      await charger(); majCoquille();
      location.hash = '#/b/' + id;
    } catch (e) { S.creation = false; majDetail(); toast(e.message, 'ko'); }
  }

  /* ── les trois maisons : un petit prix, un classique, un premium, côte à côte ── */
  const GAMME_NOM = { petit: 'Petit prix', classique: 'Classique', premium: 'Premium' };
  function blocTrio() {
    const t = S.trio;
    if (t === undefined) { chargerTrio(); return '<section class="trio" id="trio"><div class="chargement">Chargement…</div></section>'; }
    let h = '<section class="trio" id="trio" aria-labelledby="trio-titre"><p class="surtitre">Ou trois maisons pour démarrer</p><h2 id="trio-titre">Un petit prix, un classique, un premium : compare, puis lance.</h2>' +
      '<p class="doux sous">Margaux choisit trois secteurs qui marchent à leur niveau de prix ; Nils y trouve les vraies fiches du catalogue de ton fournisseur ; la tour les chiffre et les classe. Deux appels à Claude (quelques centimes sur ta clé), rien n\'est acheté.</p>' +
      '<form data-form="trio" class="trio-form" novalidate><label class="champ"><span>Un thème <em>facultatif</em></span><input name="theme" type="text" maxlength="120" autocomplete="off" placeholder="Ex. la maison, le sport, les animaux, le bureau" value="' + esc((t && t.theme) || '') + '"></label>' +
      '<label class="champ"><span>Consignes <em>facultatif</em></span><input name="consignes" type="text" maxlength="600" autocomplete="off" placeholder="Ex. rien d\'encombrant, pas de saisonnier" value="' + esc((t && t.consignes) || '') + '"></label>' +
      '<button class="btn" type="submit"' + (S.trioEnCours ? ' disabled' : '') + '>' + (S.trioEnCours ? 'Margaux et Nils cherchent…' : t ? 'Trois autres maisons' : 'Proposer trois maisons') + '</button></form>';
    if (S.trioEnCours) h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Margaux</strong> choisit les secteurs, <strong>Nils</strong> cherche leurs produits chez le fournisseur : une minute environ.</p></div>';
    if (t && (t.maisons || []).length) h += '<div class="trio-grille">' + t.maisons.map(carteTrio).join('') + '</div>' +
      '<p class="petit doux">Proposées le ' + esc(new Date(t.le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })) + (t.cout ? ' (' + usd(t.cout) + ')' : '') + '. Les chiffres sont ceux du catalogue, port estimé. Le score sur 100 additionne la marge, la tenue en pub payante, la popularité chez les autres vendeurs et le stock.</p>';
    return h + '</section>';
  }
  function carteTrio(m) {
    const ch = m.chiffres || {}, ps = m.produits || [];
    return '<article class="trio-maison"><div class="trio-tete"><span class="pill contour">' + esc(GAMME_NOM[m.gamme] || m.gamme) + '</span><h3>' + esc(m.secteur) + '</h3><p>' + esc(m.angle) + '</p></div>' +
      (ps.length ? '<dl class="trio-chiffres"><div><dt>Prix moyen</dt><dd>' + eur(ch.prix_moyen) + '</dd></div><div><dt>Marge moyenne</dt><dd>' + eur(ch.marge_moyenne) + '</dd></div><div><dt>Pub payante</dt><dd>' + ch.rentables + ' sur ' + ps.length + '</dd></div></dl>' +
        '<ul class="trio-produits">' + ps.map((p) => '<li title="' + esc(p.nom) + '"><img src="' + esc(p.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="trio-nom">' + esc(p.nom_fr || p.nom) + '</span><span class="trio-prix">' + eur(p.chiffres.prix) + '</span><span class="trio-marge">marge ' + eur(p.chiffres.marge) + '</span><span class="petit doux" title="Marge ' + p.score.marge + ', pub ' + p.score.pub + ', popularité ' + p.score.popularite + ', stock ' + p.score.stock + (p.score.port ? ', port offert ' + p.score.port : '') + '">Score ' + p.score.total + ' sur 100</span></li>').join('') + '</ul>'
        : '<p class="petit doux">Le catalogue du fournisseur n\'a rien rendu pour ce secteur dans cette gamme.</p>') +
      '<p class="petit">' + esc(m.pourquoi) + '</p>' + (m.a_eviter ? '<p class="petit rouge-texte">' + esc(m.a_eviter) + '</p>' : '') +
      (m.maison_id ? '<a class="btn fantome" href="#/b/' + m.maison_id + '">Ouvrir la maison</a>' : ps.length ? '<button type="button" class="btn noir" data-action="trio-lancer" data-gamme="' + esc(m.gamme) + '" data-secteur="' + esc(m.secteur) + '">Lancer cette maison</button>' : '') + '</article>';
  }
  async function chargerTrio() {
    if (S.trioCharge) return;
    S.trioCharge = true;
    try { const r = await lire('trio'); S.trio = r.trio || null; } catch (e) { S.trio = null; }
    const z = $('#trio'); if (z) z.outerHTML = blocTrio();
  }
  async function proposerTrio(form) {
    if (S.trioEnCours) return;
    S.trioEnCours = true; const z0 = $('#trio'); if (z0) z0.outerHTML = blocTrio();
    try { const r = await agir('trio_proposer', { theme: form.theme.value.trim(), consignes: form.consignes.value.trim() }); S.trio = r.trio; toast('Trois maisons proposées (' + usd(r.cout) + ')', 'ok'); }
    catch (e) { toast(e.message, 'ko'); }
    S.trioEnCours = false; const z = $('#trio'); if (z) z.outerHTML = blocTrio();
  }
  async function creerMaison(form) {
    if (S.creation) return;
    const secteur = form.secteur.value.trim(), gamme = (form.querySelector('input[name="gamme"]:checked') || {}).value || 'classique', notes = form.notes.value.trim();
    const pieces = Number((form.querySelector('input[name="pieces"]:checked') || {}).value) || 12, style = (form.querySelector('input[name="style"]:checked') || {}).value || 'auto';
    if (secteur.length < 3) { toast('Donne le secteur de la maison.', 'ko'); form.secteur.focus(); return; }
    S.creation = true; majDetail();
    try {
      const r = await agir('maison_creer', { secteur, gamme, notes, pieces, style });
      S.creation = false; S.onglet = 'maison';
      await charger(); majCoquille();
      location.hash = '#/b/' + r.boutique.id;
    } catch (e) { S.creation = false; majDetail(); toast(e.message, 'ko'); }
  }

  /* ── une maison : son assortiment à valider, puis ses produits ── */
  const ROLE_NOM = { phare: 'Produit phare', complement: 'Complément', accessoire: 'Accessoire', entree: 'Prix d\'entrée', premium: 'Haut de gamme' };
  function panneauMaison(b) {
    const m = b.maison || {}, a = m.assortiment;
    if (!a || !(a.produits || []).length) {
      // (Nils arrêté : le panneau le dit au lieu de montrer un travail en cours ; le bandeau d'en haut dit quoi faire)
      const x = (b.chaine || []).find((e) => e.id === 'assortiment') || {};
      if (x.etat === 'erreur') {
        const g = (m.gamme || 'classique');
        return '<div class="formulaire"><p><strong>Nils s\'est arrêté avant de proposer l\'assortiment.</strong></p><p class="petit doux">' + esc(x.erreur || 'Le catalogue n\'a pas donné assez de produits pour ce secteur.') + '</p>' +
          '<form data-form="maison-regler" class="formulaire" novalidate><label class="champ"><span>Le secteur</span><input name="secteur" type="text" maxlength="80" value="' + esc(m.secteur || b.nom || '') + '" required></label>' +
          '<fieldset class="champ gammes-choix"><legend>La gamme</legend><div class="segment">' + [['petit', 'Petit prix'], ['classique', 'Classique'], ['premium', 'Premium'], ['prestige', 'Très haut de gamme']].map(([v, n]) => '<label><input type="radio" name="gamme" value="' + v + '"' + (v === g ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div></fieldset>' +
          '<div class="video-actions"><button class="btn noir" type="submit">Relancer Nils avec ce secteur</button></div><p class="petit doux">Un secteur plus large (« cheminées et poêles » plutôt que « poêles au bioéthanol ») ou une autre gamme trouve plus de produits.</p></form></div>';
      }
      return attenteEquipe('Nils compose l\'assortiment dans le catalogue de ton fournisseur : secteur « ' + (m.secteur || b.nom) + ' ».');
    }
    if (!a.valide_le) {
      const cartes = a.produits.map((p, k) => {
        const e = p.chiffres || {}, v = PUB_VERDICT[e.pub] || null, coche = k < (m.pieces || a.cible || 12) && (p.potentiel >= 40 || k < 3);
        return '<label class="assort' + (coche ? ' coche' : '') + '"><input type="checkbox" data-assort value="' + esc(p.pid) + '"' + (coche ? ' checked' : '') + '>' +
          '<span class="assort-image">' + (p.image ? '<img src="' + esc(p.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') + '<span class="assort-rang">' + (k + 1) + '</span></span>' +
          '<span class="assort-corps"><span class="assort-tags"><span class="pill contour">' + esc(ROLE_NOM[p.role] || p.role) + '</span>' + (p.collection_nom ? '<span class="pill gris">' + esc(p.collection_nom) + '</span>' : '') + '</span>' +
          '<strong class="assort-nom">' + esc(p.nom_fr || p.nom) + '</strong>' +
          '<span class="assort-potentiel" title="Potentiel selon Nils"><i style="width:' + Math.max(4, Math.min(100, p.potentiel)) + '%"></i></span><span class="petit doux">Potentiel ' + p.potentiel + ' sur 100</span>' +
          '<dl class="prod-chiffres"><div><dt>Coût rendu</dt><dd>' + (e.port_estime ? '≈ ' : '') + eur(e.rendu) + '</dd></div><div><dt>À vendre</dt><dd>' + eur(e.prix) + '</dd></div><div class="marge"><dt>Marge</dt><dd>' + eur(e.marge) + '</dd></div></dl>' +
          (v ? '<span class="prod-pied"><span class="point ' + v[0] + '" aria-hidden="true"></span><span>' + v[1] + (e.cpa_max ? ' (jusqu\'à ' + eur(e.cpa_max) + ' de pub par vente)' : '') + '</span></span>' : '') +
          '<span class="petit">' + esc(p.pourquoi || '') + '</span>' + (p.risques ? '<span class="petit rouge-texte">' + esc(p.risques) + '</span>' : '') +
          '<span class="petit doux">' + [p.listes != null ? (p.listes > 0 ? p.listes + ' boutique' + (p.listes > 1 ? 's' : '') + ' le vendent' : 'Pas encore vendu ailleurs') : null, p.stock ? p.stock + ' en stock' : null, p.delai ? 'préparé en ' + p.delai.min + ' à ' + p.delai.max + ' j' : null].filter(Boolean).join(' · ') + '</span></span></label>';
      }).join('');
      return '<div class="maison-panneau"><div class="maison-intro"><p class="surtitre">L\'assortiment proposé par Nils</p><h2>' + esc(m.secteur || b.nom) + '</h2>' + (a.resume ? '<p>' + esc(a.resume) + '</p>' : '') +
        '<p class="petit doux">' + a.produits.length + ' produits retenus sur ' + (a.candidats || '?') + ' fiches lues chez le fournisseur. Les chiffres sont ceux du catalogue (port estimé tant que le fournisseur ne l\'a pas confirmé). Coche ceux que tu gardes.</p></div>' +
        '<div class="assort-grille">' + cartes + '</div>' +
        ((a.ensembles || []).length ? '<div class="assort-compos"><p class="surtitre">Les compositions de Nils</p><ul class="liste-simple">' + a.ensembles.map((x) => '<li><strong>' + esc(x.nom) + '</strong> <span class="doux petit">' + esc((x.pids || []).map((pid) => { const p = a.produits.find((y) => y.pid === pid); return p ? (p.nom_fr || p.nom) : null; }).filter(Boolean).join(', ')) + '</span>' + (x.idee ? '<br><span class="petit">' + esc(x.idee) + '</span>' : '') + '</li>').join('') + '</ul><p class="petit doux">Le site les montre comme des intérieurs complets : la scène, les pièces, le prix de l\'ensemble.</p></div>' : '') +
        ((a.ecartes || []).length ? '<details class="assort-ecartes"><summary class="petit">' + a.ecartes.length + ' produit' + (a.ecartes.length > 1 ? 's' : '') + ' écarté' + (a.ecartes.length > 1 ? 's' : '') + ' par Nils</summary><ul class="liste-simple">' + a.ecartes.map((x) => '<li><strong>' + esc(x.nom) + '</strong> <span class="doux petit">' + esc(x.raison) + '</span></li>').join('') + '</ul></details>' : '') +
        '<div class="barre-valider"><span class="doux" data-assort-compte></span><button type="button" class="btn noir" data-action="maison-valider">Valider l\'assortiment</button></div>' +
        // (un assortiment trop maigre ou à côté : Nils recompose avec un autre secteur, une autre gamme, d'autres consignes)
        '<details class="assort-recomposer"><summary class="petit">Recomposer l\'assortiment</summary>' +
        '<form data-form="maison-regler" data-recomposer="1" class="formulaire" novalidate><label class="champ"><span>Le secteur</span><input name="secteur" type="text" maxlength="80" value="' + esc(m.secteur || b.nom || '') + '" required></label>' +
        '<fieldset class="champ gammes-choix"><legend>La gamme</legend><div class="segment">' + [['petit', 'Petit prix'], ['classique', 'Classique'], ['premium', 'Premium'], ['prestige', 'Très haut de gamme']].map(([v, n]) => '<label><input type="radio" name="gamme" value="' + v + '"' + (v === (m.gamme || 'classique') ? ' checked' : '') + '><span>' + n + '</span></label>').join('') + '</div></fieldset>' +
        '<label class="champ"><span>Consignes</span><textarea name="notes" rows="4" maxlength="900">' + esc(m.notes || '') + '</textarea></label>' +
        '<div class="video-actions"><button class="btn" type="submit">Recomposer (quelques centimes)</button></div><p class="petit doux">La proposition actuelle est remplacée. Rien n\'est acheté.</p></form></details></div>';
    }
    const ps = m.produits || [];
    const enFab = ps.filter((p) => p.statut === 'fabrication').length, prets = ps.filter((p) => p.statut === 'prete').length, enLigne = ps.filter((p) => p.statut === 'en_ligne').length;
    const domaine = blocDomaine(b);
    // (les consignes de la maison, relues par l'équipe à chaque mission : à corriger quand l'assortiment réel s'écarte de
    // l'idée de départ, puis « Refaire » la mission concernée)
    const consignes = '<details class="assort-recomposer"><summary class="petit">Les consignes de la maison</summary><form data-form="maison-consignes" class="formulaire" novalidate>' +
      '<label class="champ"><span>Le secteur</span><input name="secteur" type="text" maxlength="80" value="' + esc(m.secteur || '') + '" required></label>' +
      '<label class="champ"><span>Consignes</span><textarea name="notes" rows="5" maxlength="900">' + esc(m.notes || '') + '</textarea></label>' +
      // (le nom de chaque collection qui a encore une pièce : celui que le site montre et que toute l'équipe lit)
      ((m.collections || []).length ? '<fieldset class="champ"><legend>Le nom des collections</legend>' + m.collections.map((x) => '<label class="champ"><span>' + esc('Collection de ' + x.pieces + ' pièce' + (x.pieces > 1 ? 's' : '')) + '</span><input name="col-' + esc(x.cle) + '" data-cle="' + esc(x.cle) + '" type="text" maxlength="40" value="' + esc(x.nom || '') + '"></label>').join('') + '</fieldset>' : '') +
      // (la collection de chaque pièce : une pièce rangée dans la mauvaise famille se déplace ici)
      ((m.collections || []).length > 1 && (m.pieces_collections || []).length ? '<fieldset class="champ"><legend>La collection de chaque pièce</legend>' + m.pieces_collections.map((p) => '<label class="champ"><span>' + esc(p.nom) + '</span><select data-piece="' + esc(p.id) + '">' + m.collections.map((x) => '<option value="' + esc(x.cle) + '"' + (x.cle === p.collection ? ' selected' : '') + '>' + esc(x.nom) + '</option>').join('') + '</select></label>').join('') + '</fieldset>' : '') +
      '<div class="video-actions"><button class="btn" type="submit">Enregistrer les consignes</button></div><p class="petit doux">L\'équipe les lit avant chaque mission. Pour réécrire ce qui est déjà fait, « Refaire » la mission (la stratégie SEO refait aussi l\'accueil et le journal).</p></form></details>';
    const photos = ps.filter((p) => p.studio_possible);
    return '<div class="maison-panneau"><div class="maison-intro"><p class="surtitre">Les produits de la maison</p><h2>' + esc((b.marque || {}).nom || b.nom) + '</h2>' +
      '<p class="petit doux">' + [enLigne ? enLigne + ' en ligne' : null, prets ? prets + ' prêt' + (prets > 1 ? 's' : '') + ' (ils ouvrent avec la maison)' : null, enFab ? enFab + ' en fabrication' : null].filter(Boolean).join(' · ') + (m.marque_prete ? '' : ' · Les textes, l\'offre et les photos de chaque produit attendent la marque de la maison (son nom, sa plateforme, sa charte).') + '</p></div>' +
      '<div class="maison-produits">' + ps.map((p) => '<a class="maison-produit" href="#/b/' + p.id + '"><span class="vignette">' + (p.image_url ? '<img src="' + esc(p.image_url) + '" alt="" loading="lazy">' : '') + '</span>' +
        '<span class="carte-infos"><strong>' + esc(p.produit_nom || p.nom) + '</strong><span class="carte-pied"><span class="pill ' + (STATUT_CLASSE[p.statut] || '') + '">' + esc(p.statut_nom) + '</span>' + (p.prix ? '<span class="mono">' + eur(p.prix) + '</span>' : '') + (p.role ? '<span class="doux petit">' + esc(ROLE_NOM[p.role] || p.role) + '</span>' : '') + '</span>' +
        (p.statut === 'fabrication' ? '<span class="progression" aria-label="' + p.avancement.faites + ' étapes sur ' + p.avancement.total + '"><i style="width:' + Math.round((p.avancement.faites / Math.max(1, p.avancement.total)) * 100) + '%"></i></span>' : '') + '</span></a>').join('') + '</div>' +
      (photos.length ? '<div class="devis-videos"><div><p class="surtitre">Les photos du studio, pour tous les produits</p><p class="petit doux">Iris met en scène chacun des ' + photos.length + ' produit' + (photos.length > 1 ? 's' : '') + ' prêt' + (photos.length > 1 ? 's' : '') + ' (le vrai produit, contrôlé contre ses photos), un par un : environ ' + dollars(photos.length * (m.photos_devis || 3.45)) + ' au plus en tout, ' + dollars(m.photos_devis || 3.45) + ' par produit, sur ton budget IA du jour.</p></div>' +
        '<div class="video-actions"><button type="button" class="btn" data-action="maison-photos" data-n="' + photos.length + '" data-devis="' + esc(photos.length * (m.photos_devis || 3.45)) + '">Faire les photos (environ ' + dollars(photos.length * (m.photos_devis || 3.45)) + ')</button></div></div>' : '') + domaine + consignes + '</div>';
  }
  // Le domaine de la maison : chercher (gratuit), acheter sur ton clic (le prix est celui du registre), suivre
  function exempleDomaine(b) {
    const nom = String(((b.marque || {}).nom) || b.nom || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return (nom || 'votre-maison') + '.fr';
  }
  function blocDomaine(b) {
    const d = (b.maison || {}).domaine || {};
    const tete = '<p class="surtitre">Le nom de domaine</p>';
    if (d.etat === 'actif') return '<div class="devis-videos bloc-domaine"><div>' + tete + '<p><strong>' + esc(d.nom) + '</strong> : la maison y est en ligne. Les anciennes adresses y renvoient, le paiement et les e-mails le prennent.</p></div><div class="video-actions"><a class="btn" href="' + esc(d.url) + '" target="_blank" rel="noopener">Ouvrir ' + esc(d.nom) + '</a></div></div>';
    if (d.etat && d.etat !== 'propose' && d.etat !== 'erreur') return '<div class="devis-videos bloc-domaine"><div>' + tete + '<p><strong>' + esc(d.nom) + '</strong> : ' + esc((d.etat_nom || '').toLowerCase()) + '.</p>' + (d.externe && d.dns ? reglagesDns(d) : '<p class="petit doux">' + (d.etat === 'branche' ? 'Le domaine est posé sur le projet de la maison ; la tour y publie la maison (elle doit être en ligne) et vérifie qu\'il répond. Un nouveau domaine met parfois quelques heures.' : d.externe ? 'La tour pose le domaine sur le projet de la maison et lit les réglages à faire chez ton registrar.' : 'La tour suit la commande au registre et branche le domaine dès qu\'il est à toi.') + '</p>') + (d.alerte ? '<p class="petit rouge-texte">' + esc(d.alerte) + '</p>' : '') + (d.erreur ? '<p class="petit rouge-texte">' + esc(d.erreur) + '</p>' : '') + '</div></div>';
    const props = (d.propositions || []).filter((x) => !x.ailleurs), fr = (d.propositions || []).find((x) => x.ailleurs);
    const libres = props.filter((x) => x.libre && x.prix && x.prix.premiere > 0);
    return '<div class="devis-videos bloc-domaine"><div>' + tete + '<p class="petit doux">Une adresse à elle (' + esc(exempleDomaine(b)) + ' plutôt que comptoir-boutiques.vercel.app/b/…) : plus simple à dire, à mettre dans une pub, sur un colis, et mieux rangée par Google. La maison y est mise à la racine, ses pièces à leur adresse.</p>' +
      (d.erreur ? '<p class="petit rouge-texte">' + esc(d.erreur) + '</p>' : '') +
      (libres.length ? '<ul class="liste-domaines">' + libres.map((x) => '<li><span><strong>' + esc(x.domaine) + '</strong> <span class="petit doux">' + dollars(x.prix.premiere) + ' la première année' + (x.prix.renouvellement ? ', puis ' + dollars(x.prix.renouvellement) + ' par an' : '') + '</span></span><button type="button" class="btn petit" data-action="domaine-acheter" data-domaine="' + esc(x.domaine) + '" data-prix="' + esc(x.prix.premiere) + '" data-renouv="' + esc(x.prix.renouvellement || 0) + '">Acheter (' + dollars(x.prix.premiere) + ')</button></li>').join('') + '</ul>' : '') +
      (props.length && !libres.length ? '<p class="petit">Aucun des noms essayés n\'est libre (' + esc(props.map((x) => x.domaine).slice(0, 6).join(', ')) + ').</p>' : '') +
      (props.filter((x) => x.libre === false).length && libres.length ? '<p class="petit doux">Déjà pris : ' + esc(props.filter((x) => x.libre === false).map((x) => x.domaine).slice(0, 6).join(', ')) + '.</p>' : '') +
      (fr ? '<p class="petit">' + (fr.libre ? '<strong>' + esc(fr.domaine) + '</strong> est libre à l\'Afnic : prends-le chez ton registrar (OVH par exemple), puis branche-le ci-dessous.' : fr.libre === false ? esc(fr.domaine) + ' est déjà pris.' : 'L\'Afnic n\'a pas répondu pour ' + esc(fr.domaine) + '.') + '</p>' : '') +
      '<div class="ligne-domaine"><input type="text" data-domaine-nom maxlength="80" autocomplete="off" spellcheck="false" aria-label="Le nom voulu" placeholder="Un autre nom ? (facultatif) ' + esc(exempleDomaine(b).replace(/\.fr$/, '')) + ', ' + esc(exempleDomaine(b).replace(/\.fr$/, '.design')) + '…"><button type="button" class="btn" data-action="domaine-proposer">' + (props.length ? 'Chercher à nouveau' : 'Chercher un domaine') + '</button></div>' +
      '<p class="petit doux">Vercel vend le .com, le .design, le .studio et le .house (le renouvellement est souvent plus cher que la première année : il est affiché). Il ne vend pas le .fr : prends-le chez ton registrar, puis branche-le ici.</p>' +
      '<details class="domaine-externe"><summary>Tu as déjà un domaine (un .fr pris chez OVH, par exemple)&nbsp;?</summary><div class="ligne-domaine"><input type="text" data-domaine-externe maxlength="120" autocomplete="off" spellcheck="false" aria-label="Ton domaine" placeholder="' + esc(exempleDomaine(b)) + '"><button type="button" class="btn" data-action="domaine-brancher">Brancher ce domaine</button></div><p class="petit doux">Rien n\'est acheté : la tour le pose sur le projet de la maison et te montre les deux réglages à faire chez ton registrar.</p></details>' +
      '</div></div>';
  }
  // Les réglages DNS d'un domaine pris ailleurs (lus chez Vercel), à faire chez le registrar
  function reglagesDns(d) {
    const x = d.dns || {}, sous = (n) => { const v = String(n || ''); return v === d.nom ? '(vide)' : v.endsWith('.' + d.nom) ? v.slice(0, -(d.nom.length + 1)) : v; };
    const lignes = [['A', '(vide)', x.a], ['CNAME', 'www', x.cname]].concat((x.verification || []).map((y) => [y.type || 'TXT', sous(y.nom), y.valeur]));
    return '<p class="petit">' + (x.bon ? 'Les réglages DNS sont bons : Vercel prépare le certificat, la tour vérifie que le site répond.' : 'À faire chez ton registrar (OVH : Web Cloud, Noms de domaine, ' + esc(d.nom) + ', Zone DNS, Ajouter une entrée) :') + '</p>' +
      (x.bon ? '' : '<table class="liste-dns"><thead><tr><th>Type</th><th>Sous-domaine</th><th>Cible</th></tr></thead><tbody>' + lignes.map((l) => '<tr><td>' + esc(l[0]) + '</td><td>' + esc(l[1]) + '</td><td><code>' + esc(l[2] || '') + '</code></td></tr>').join('') + '</tbody></table>' +
      '<p class="petit doux">Supprime d\'abord les anciennes entrées A, AAAA ou CNAME de la racine et de www (OVH en met par défaut vers sa page d\'attente). La tour relit les réglages toutes les dix minutes ; un changement met de quelques minutes à quelques heures.</p>');
  }

  /* ── le détail d'une boutique ── */
  function majDetail() {
    const z = $('#detail');
    if (!z) return;
    if (S.sel === 'nouvelle') { z.innerHTML = vueNouvelle(); return; }
    const b = S.b;
    if (!b) return;
    if (!$('#b-tete', z)) {
      z.innerHTML = '<div id="b-tete"></div><div id="b-chaine" class="chaine-zone"></div><div id="b-bandeau"></div>' +
        '<div class="espace"><div class="apercu"><div class="apercu-barre"><div class="segment" role="group" aria-label="Appareil"><button type="button" data-appareil="ordi">Ordinateur</button><button type="button" data-appareil="mobile">Mobile</button></div>' +
        '<select data-page aria-label="Page de la boutique"><option value="accueil">Accueil</option><option value="contact">Contact</option><option value="suivi">Suivi de commande</option><option value="merci">Merci (après paiement)</option><option value="livraison-retours">Livraison et retours</option><option value="cgv">CGV</option><option value="mentions-legales">Mentions légales</option><option value="confidentialite">Confidentialité</option></select>' +
        '<button type="button" class="btn fantome petit" data-action="recharger">Recharger</button></div>' +
        '<div class="apercu-zone" data-appareil="ordi"><div class="apercu-cadre"><iframe title="Aperçu de la boutique" referrerpolicy="no-referrer"></iframe></div><div class="apercu-attente" hidden></div></div></div>' +
        '<div class="edition"><nav class="onglets" role="tablist"></nav><div id="b-alertes"></div><div class="panneau" id="panneau"></div></div></div>';
      $('iframe', z).addEventListener('load', () => ajusterApercu());
      S.apercu.signature = null; S.sale = false;
    }
    majTete(); majChaine(); majBandeau(); majOnglets(); majAlertes();
    if (!S.sale) majPanneau();
    majApercu();
  }
  function appliquer(b, force) {
    setTimeout(majTitre, 0);
    const avant = S.b;
    S.b = b;
    // la ligne de la liste suit
    const i = S.d.boutiques.findIndex((x) => x.id === b.id);
    const resume = { id: b.id, slug: b.slug, nom: b.nom, genre: b.genre, maison_id: b.maison_id, secteur: b.secteur, statut: b.statut, statut_nom: b.statut_nom, produit_nom: b.produit_nom, prix: b.prix, avancement: b.avancement, couleurs: b.couleurs, ventes: b.ventes, image_url: b.image ? (b.liens || {})[b.image] : null, url: b.url };
    if (i >= 0) S.d.boutiques[i] = Object.assign({}, S.d.boutiques[i], resume); else S.d.boutiques.unshift(resume);
    majListe();
    suivreVideos(); suivre3d(); suivreFilms(); suivreRushes(); suivreReseaux();
    if (force || !avant || avant.id !== b.id) { majDetail(); return; }
    majTete(); majChaine(); majBandeau(); majAlertes();
    if (((b.reseaux || {}).attente || 0) !== ((avant.reseaux || {}).attente || 0)) majOnglets();
    if (!S.sale && (b.updated_at !== avant.updated_at)) majPanneau();
    majApercu();
  }

  function majTete() {
    const b = S.b, z = $('#b-tete');
    if (!z) return;
    const enLigne = b.statut === 'en_ligne' || b.statut === 'pause';
    z.className = 'tete';
    z.innerHTML = '<div class="tete-titre"><div class="tete-ligne"><h1>' + esc(b.nom || 'Nouvelle boutique') + '</h1><span class="pill ' + (STATUT_CLASSE[b.statut] || '') + '">' + esc(b.statut_nom) + '</span></div>' +
      '<p class="doux">' + esc(b.produit_nom || (b.source.lien ? b.source.lien.replace(/^https?:\/\/(www\.)?/, '').slice(0, 70) : 'Produit en cours de lecture')) + (b.prix ? ' · <span class="mono">' + eur(b.prix) + '</span>' : '') + (b.cout_usd ? ' · IA ' + usd(b.cout_usd) : '') +
      (b.url ? ' · <a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + esc(b.url.replace(/^https:\/\//, '')) + '</a>' : '') + '</p>' +
      (b.import && b.import.de ? '<p class="petit doux">' + (b.import.etat === 'fichiers' ? '<span class="pill jaune">Import inachevé</span> ' + b.import.fichiers.recus + ' fichier' + (b.import.fichiers.recus > 1 ? 's' : '') + ' vérifié' + (b.import.fichiers.recus > 1 ? 's' : '') + ' sur ' + b.import.fichiers.attendus + ' : termine-le pour que la boutique reparte.' : 'Importée de « ' + esc(b.import.de.nom || b.import.de.slug || '') + ' »' + (b.import.fichiers.manquants.length ? ', ' + b.import.fichiers.manquants.length + ' fichier' + (b.import.fichiers.manquants.length > 1 ? 's' : '') + ' manquant' + (b.import.fichiers.manquants.length > 1 ? 's' : '') : '') + '.') + '</p>' : '') + '</div>' +
      '<div class="tete-actions">' +
      (b.dans_maison ? '<a class="btn fantome" href="#/b/' + b.dans_maison.id + '">Maison ' + esc(b.dans_maison.nom) + '</a>' : '') +
      (b.statut === 'en_ligne' && !b.maison_id ? '<label class="interrupteur" title="' + (b.ventes ? 'Fermer les ventes' : 'Ouvrir les ventes : le bouton Ajouter au panier ouvre le paiement') + '"><input type="checkbox" data-action="ventes"' + (b.ventes ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>' + (b.ventes ? 'Ventes ouvertes' : 'Ventes fermées') + '</span></label>' : '') +
      (b.url && b.en_ligne ? '<a class="btn" href="' + esc(b.url) + '" target="_blank" rel="noopener">Voir en ligne <span aria-hidden="true">↗</span></a>' : '') +
      (enLigne ? '<button class="btn fantome" data-action="pause">' + (b.statut === 'pause' ? 'Reprendre' : 'Mettre en pause') + '</button>' : '') +
      (b.statut === 'prete' && !b.maison_id ? '<button class="btn noir" data-action="publier">Mettre en ligne</button>' : '') +
      (b.import && b.import.etat === 'fichiers' ? '<button class="btn noir" data-action="import-fin">Terminer l\'import</button>' : '') +
      '<button class="btn fantome" data-action="exporter" title="Un .zip avec tout le travail de l\'équipe et les photos">Exporter</button>' +
      '<button class="btn fantome" data-action="archiver">Archiver</button></div>';
  }

  /* ── l'export et l'import d'une boutique : le zip se fait et se lit ici (les photos ne passent pas par la tour) ── */
  // (rangé sans compression : les photos le sont déjà ; à la lecture, un zip recompressé ailleurs se lit aussi)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipper(fichiers) {
    const enc = new TextEncoder(), parts = [], central = [];
    const d = new Date(), heure = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xFFFF, jour = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xFFFF;
    let off = 0;
    for (const f of fichiers) {
      const nom = enc.encode(f.nom), crc = crc32(f.octets), n = f.octets.length;
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(10, heure, true); h.setUint16(12, jour, true);
      h.setUint32(14, crc, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nom.length, true);
      parts.push(new Uint8Array(h.buffer), nom, f.octets);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(12, heure, true); c.setUint16(14, jour, true);
      c.setUint32(16, crc, true); c.setUint32(20, n, true); c.setUint32(24, n, true); c.setUint16(28, nom.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nom);
      off += 30 + nom.length + n;
    }
    const taille = central.reduce((t, x) => t + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, fichiers.length, true); e.setUint16(10, fichiers.length, true); e.setUint32(12, taille, true); e.setUint32(16, off, true);
    return new Blob(parts.concat(central, [new Uint8Array(e.buffer)]), { type: 'application/zip' });
  }
  async function dezipper(blob) {
    const buf = new Uint8Array(await blob.arrayBuffer()), v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), dec = new TextDecoder();
    let e = buf.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Ce fichier n\'est pas un zip lisible.');
    const n = v.getUint16(e + 10, true), out = new Map();
    let p = v.getUint32(e + 16, true);
    for (let k = 0; k < n; k++) {
      if (p + 46 > buf.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('Le zip est abîmé.');
      const methode = v.getUint16(p + 10, true), taille = v.getUint32(p + 20, true), lgNom = v.getUint16(p + 28, true), lgExtra = v.getUint16(p + 30, true), lgCom = v.getUint16(p + 32, true), loc = v.getUint32(p + 42, true);
      const nom = dec.decode(buf.subarray(p + 46, p + 46 + lgNom));
      p += 46 + lgNom + lgExtra + lgCom;
      if (nom.endsWith('/') || /^__MACOSX\//.test(nom)) continue;
      const debut = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true), brut = buf.subarray(debut, debut + taille);
      if (methode === 0) out.set(nom, brut);
      else if (methode === 8) out.set(nom, new Uint8Array(await new Response(new Blob([brut]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()));
      else throw new Error('Ce zip utilise une compression que le Comptoir ne lit pas.');
    }
    return out;
  }
  async function sha1Hex(u8) { return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', u8))).map((x) => x.toString(16).padStart(2, '0')).join(''); }
  async function exporterBoutique(id, bouton) {
    const libelle = bouton.textContent;
    bouton.disabled = true;
    try {
      bouton.textContent = 'Préparation…';
      const r = await lire('exporter', { id });
      const man = r.manifeste, parChemin = new Map(), fichiers = [], ratés = [];
      man.boutiques.forEach((x) => x.fichiers.forEach((f) => parChemin.set(f.chemin, f)));
      let n = 0;
      for (const l of r.liens) {
        bouton.textContent = 'Fichiers ' + (++n) + ' sur ' + r.liens.length + '…';
        const f = parChemin.get(l.chemin);
        try {
          const x = l.url ? await fetch(l.url) : null;
          if (!x || !x.ok) throw new Error('absent');
          const u8 = new Uint8Array(await x.arrayBuffer());
          Object.assign(f, { taille: u8.length, sha1: await sha1Hex(u8) });
          fichiers.push({ nom: l.zip, octets: u8 });
        } catch (x) { ratés.push(l.chemin); f.absent = true; }
      }
      // (un fichier introuvable dans le stockage ne part pas : l'import ne l'attendra pas)
      man.boutiques.forEach((x) => { x.fichiers = x.fichiers.filter((f) => !f.absent); });
      const enc = new TextEncoder();
      const blob = zipper([{ nom: 'boutique.json', octets: enc.encode(JSON.stringify(man, null, 1)) }, { nom: 'LISEZMOI.txt', octets: enc.encode(r.lisezmoi) }].concat(fichiers));
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = r.fichier;
      document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      toast('Export prêt : ' + r.fichier + ' (' + fichiers.length + ' fichier' + (fichiers.length > 1 ? 's' : '') + ', ' + (blob.size / 1048576).toFixed(1).replace('.', ',') + ' Mo)' + (ratés.length ? ' ; ' + ratés.length + ' introuvable' + (ratés.length > 1 ? 's' : '') + ' dans le stockage' : ''), ratés.length ? 'ko' : 'ok');
    } catch (x) { toast(x.message, 'ko'); }
    finally { if (bouton.isConnected) { bouton.disabled = false; bouton.textContent = libelle; } }
  }
  async function importerZip(fichier) {
    if (S.importEnCours) return;
    const etat = (t) => { const z = $('[data-import-etat]'); if (z) z.textContent = t; };
    S.importEnCours = true;
    try {
      etat('Lecture du zip…');
      const z = await dezipper(fichier);
      const cle = Array.from(z.keys()).filter((k) => /(^|\/)boutique\.json$/.test(k)).sort((x, y) => x.length - y.length)[0];
      if (!cle) throw new Error('boutique.json manque : ce zip ne vient pas d\'un export du Comptoir.');
      const prefixe = cle.slice(0, -'boutique.json'.length);
      let man;
      try { man = JSON.parse(new TextDecoder().decode(z.get(cle))); } catch (x) { throw new Error('boutique.json est illisible.'); }
      const bs = Array.isArray(man.boutiques) ? man.boutiques : [], racine = bs[0] || {}, nf = bs.reduce((t, x) => t + (x.fichiers || []).length, 0);
      etat('');
      if (!(await confirmer('Importer « ' + (racine.nom || racine.slug || 'la boutique') + ' » ?', (racine.genre === 'maison' ? 'Une maison et ' + (bs.length - 1) + ' produit' + (bs.length > 2 ? 's' : '') : 'Une boutique') + ', ' + nf + ' fichier' + (nf > 1 ? 's' : '') + ' (photos, logos). Elle arrive sous une nouvelle adresse, pas en ligne, ventes fermées, mode automatique éteint ; chaque fichier est vérifié à l\'arrivée. Rien n\'est dépensé.', 'Importer'))) return;
      etat('Création de la boutique…');
      const r = await agir('importer', { manifeste: man });
      let n = 0;
      for (const e of r.envois) {
        etat('Envoi des fichiers : ' + (++n) + ' sur ' + r.envois.length);
        const octets = z.get(prefixe + e.zip);
        if (!octets) continue;
        try { await fetch(e.url, { method: 'PUT', headers: { 'Content-Type': e.type, 'x-upsert': 'true' }, body: new Blob([octets], { type: e.type }) }); } catch (x) { /* dit à la vérification */ }
      }
      const f = await terminerImport(r.racine, etat);
      await charger(); majCoquille();
      location.hash = '#/b/' + r.racine;
      montrerImport(f.diff);
    } catch (x) { toast(x.message, 'ko'); }
    finally { S.importEnCours = false; etat(''); const i = $('[data-import-zip]'); if (i) i.value = ''; }
  }
  async function terminerImport(id, etat) {
    let f = null;
    for (let k = 0; k < 40; k++) {
      f = await agir('importer_fin', { id });
      if (!f.reste) return f;
      if (etat) etat('Vérification : encore ' + f.reste + ' fichier' + (f.reste > 1 ? 's' : '') + '…');
    }
    throw new Error('La vérification n\'a pas fini : rouvre la boutique et clique « Terminer l\'import ».');
  }
  // le compte rendu : ce qui est arrivé, ce qui manque, l'état où chaque boutique repart
  function montrerImport(diff) {
    const m = document.createElement('div');
    m.className = 'modale';
    const ligne = (x) => '<li><strong>' + esc(x.nom || x.slug) + '</strong>' + (x.genre === 'maison' ? ' <span class="doux">(maison)</span>' : '') + ' <span class="pill ' + (x.statut === 'prete' ? 'bleu' : 'jaune') + '">' + (x.statut === 'prete' ? 'Prête' : 'En fabrication') + '</span><br><span class="petit">' +
      x.fichiers.recus + ' fichier' + (x.fichiers.recus > 1 ? 's' : '') + ' sur ' + x.fichiers.attendus + ', ' + x.photos + ' photo' + (x.photos > 1 ? 's' : '') + (x.marque ? ', marque ' + esc(x.marque) : '') + (x.logos ? ', ' + x.logos + ' logo' + (x.logos > 1 ? 's' : '') : '') + ', ' + x.missions.faites + ' mission' + (x.missions.faites > 1 ? 's' : '') + ' sur ' + x.missions.total + (x.guides ? ', ' + x.guides + ' guide' + (x.guides > 1 ? 's' : '') : '') + '</span>' +
      (x.fichiers.manquants.length ? '<br><span class="petit rouge-texte">Manquant' + (x.fichiers.manquants.length > 1 ? 's' : '') + ' : ' + esc(x.fichiers.manquants.slice(0, 6).map((y) => y.fichier + ' (' + y.raison + ')').join(', ')) + (x.fichiers.manquants.length > 6 ? '…' : '') + '</span>' : '') + '</li>';
    m.innerHTML = '<div class="modale-carte large" role="dialog" aria-modal="true" aria-labelledby="import-fait"><h3 id="import-fait">Import terminé</h3><ul class="import-diff">' + (diff || []).map(ligne).join('') + '</ul>' +
      '<p class="petit doux">' + ((diff || [])[0] && diff[0].statut === 'prete' ? 'Elle est prête : « Mettre en ligne » quand tu veux (nouvelle adresse, ventes fermées). ' : '') + ((diff || []).some((x) => x.statut === 'fabrication') ? 'Ce qui était en fabrication reprend là où il en était, sur ta clé et ton budget. ' : '') + 'Ne viennent pas : ' + esc(((diff || [])[0] || {}).sans || '') + '.</p>' +
      '<div class="modale-actions"><button class="btn noir" data-r="ok">Compris</button></div></div>';
    document.body.appendChild(m);
    const fin = () => { m.remove(); document.removeEventListener('keydown', clavier); };
    const clavier = (e) => { if (e.key === 'Escape') fin(); };
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-r]')) fin(); });
    document.addEventListener('keydown', clavier);
    const bt = $('[data-r="ok"]', m); if (bt) bt.focus();
  }

  /* ── la chaîne : l'équipe au travail ── */
  const ETAT_NOM = { attente: 'En attente', en_cours: 'En cours', fait: 'Fait', creuse: 'Vide', erreur: 'Arrêtée', bloque: 'Bloquée', bientot: 'Mission suivante' };
  function majChaine() {
    const b = S.b, z = $('#b-chaine');
    if (!z) return;
    const actuelle = b.prochaine;
    const poles = Object.fromEntries((S.d.poles || []).map((p) => [p.id, p.nom]));
    // les missions groupées par pôle, dans l'ordre de la chaîne (les « bientôt » à la fin)
    const groupes = [];
    b.chaine.forEach((e, k) => {
      const cle = e.bientot ? 'bientot' : e.service ? 'service' : e.pole;
      const g = groupes[groupes.length - 1];
      if (g && g.cle === cle) g.etapes.push([e, k]); else groupes.push({ cle, nom: e.bientot ? 'Bientôt dans l\'équipe' : e.service ? 'Tous les jours' : (poles[e.pole] || e.pole), etapes: [[e, k]] });
    });
    const carte = ([e, k]) => {
      const a = S.d.equipe[e.agent] || { prenom: '?', couleur: '#999' };
      const courante = e.id === actuelle || (e.id === 'mise_en_ligne' && e.etat === 'en_cours');
      // une mission « faite » dont le livrable est vide ne porte pas la coche : elle le dit
      const etat = e.vide ? 'creuse' : e.etat === 'attente' && courante && (S.pompe || b.statut === 'fabrication') ? 'attente' : e.etat;
      const refaire = e.etat === 'fait' && !e.bientot && !e.service && e.id !== 'mise_en_ligne' && (e.apres || b.statut !== 'fabrication');
      return '<li class="etape ' + esc(etat) + (courante ? ' courante' : '') + '" style="--c:' + esc(a.couleur) + '"' + (courante ? ' data-courante' : '') + '>' +
        '<span class="avatar" aria-hidden="true">' + (e.etat === 'fait' && !e.vide ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>' : esc(a.prenom[0])) + '</span>' +
        '<span class="etape-texte"><span class="etape-nom">' + (k + 1) + '. ' + esc(e.nom) + '</span><span class="etape-agent">' + esc(a.prenom) + ' · ' + esc(e.service ? ((ETAT_SERVICE[e.id] || ETAT_SERVICE.reseaux)[e.etat] || e.etat) : e.vide ? ETAT_NOM.creuse : e.etat === 'attente' && courante ? 'Au travail' : ETAT_NOM[e.etat] || e.etat) + (e.cout ? ' · ' + usd(e.cout) : '') + '</span>' +
        (e.note ? '<span class="etape-note" title="' + esc(e.note) + '">' + esc(e.note) + '</span>' : (e.bientot || e.service ? '<span class="etape-note">' + esc(e.fait) + '</span>' : '')) + '</span>' +
        (refaire ? '<button class="mini" data-action="refaire" data-etape="' + esc(e.id) + '" title="Refaire cette mission et les suivantes">Refaire</button>' : '') +
        (e.service ? (e.id === 'sav' ? '<a class="mini" href="#/messages" title="Ouvrir les messages des clients">Ouvrir</a>' : '<button class="mini" data-onglet="' + esc(e.id === 'approvisionnement' ? 'fournisseur' : e.id === 'visite' ? 'reglages' : e.id) + '" title="Ouvrir son onglet">Ouvrir</button>') : '') + '</li>';
    };
    const av = b.avancement || {}, ancien = $('.chaine', z), garde = ancien ? ancien.scrollLeft : 0;
    z.innerHTML = '<div class="chaine-tete"><span class="doux petit">' + (av.missions || 0) + ' missions faites sur ' + (av.total_missions || b.chaine.length) + ' · IA ' + usd(b.cout_usd || 0) + '</span><button type="button" class="btn petit" data-action="ouvrir-dossier">Le dossier de la marque</button></div>' +
      '<div class="chaine">' + groupes.map((g) => '<section class="pole' + (g.cle === 'bientot' ? ' pole-bientot' : '') + '"><h4>' + esc(g.nom) + '</h4><ol>' + g.etapes.map(carte).join('') + '</ol></section>').join('') + '</div>';
    // on garde la position de lecture ; on ne défile vers la mission en cours que quand elle change
    const c = $('[data-courante]', z), ch = $('.chaine', z), cle = b.id + ':' + actuelle;
    if (!ch) return;
    if (c && (S.chaineVue !== cle || !ancien)) ch.scrollLeft = Math.max(0, c.getBoundingClientRect().left - ch.getBoundingClientRect().left - 80);
    else ch.scrollLeft = garde;
    S.chaineVue = cle;
  }
  function majBandeau() {
    const b = S.b, z = $('#b-bandeau');
    if (!z) return;
    const e = b.chaine.find((x) => (x.etat === 'erreur' || x.etat === 'bloque'));
    if (e) {
      const a = S.d.equipe[e.agent];
      z.innerHTML = '<div class="bandeau rouge"><div><strong>' + esc(a.prenom) + (e.etat === 'bloque' ? ' bloque la boutique' : ' s\'est arrêté') + '</strong><p>' + esc(e.erreur || 'Erreur inconnue.') + '</p></div><div class="bandeau-actions"><button class="btn noir" data-action="relancer">Relancer ' + esc(a.prenom) + '</button>' + (e.id !== 'produit' ? '<button class="btn" data-action="refaire" data-etape="produit">Tout reprendre</button>' : '') + '</div></div>';
      return;
    }
    const enAttente = b.prochaine && b.chaine.find((x) => x.id === b.prochaine && x.etat === 'attente' && x.erreur);
    if (enAttente) { z.innerHTML = '<div class="bandeau jaune"><p>' + esc(enAttente.erreur) + '</p></div>'; return; }
    // des missions « faites » dont le travail est vide : elles se reprennent seules, au prix dit sur le bouton
    if (b.reprise && b.reprise.missions.length) {
      const noms = b.reprise.missions.map((id) => (b.chaine.find((x) => x.id === id) || {}).nom).filter(Boolean).map((x) => x.replace(/^./, (m) => m.toLowerCase()));
      const n = noms.length;
      z.innerHTML = '<div class="bandeau jaune"><div><strong>' + (n > 1 ? n + ' missions ont rendu un travail vide' : 'Une mission a rendu un travail vide') + '</strong><p>À refaire : ' + esc(noms.join(', ')) + '. L\'équipe les reprend seules, sans toucher au reste' + (b.statut === 'en_ligne' ? ' : la boutique reste en ligne.' : '.') + '</p></div><div class="bandeau-actions"><button class="btn noir" data-action="reprendre">Reprendre (environ ' + usd(b.reprise.devis) + ')</button></div></div>';
      return;
    }
    if (b.prochaine && b.statut !== 'fabrication') {
      const x = b.chaine.find((y) => y.id === b.prochaine) || {};
      const a = S.d.equipe[x.agent] || { prenom: 'L\'équipe' };
      z.innerHTML = '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>' + esc(a.prenom) + '</strong> ' + esc((x.fait || '').replace(/^\w/, (m) => m.toLowerCase())) + ' <span class="doux">La boutique reste en ligne pendant ce temps.</span></p></div>';
      return;
    }
    if (b.statut === 'fabrication') {
      const x = b.chaine.find((y) => y.id === b.etape) || {};
      const a = S.d.equipe[x.agent] || { prenom: 'L\'équipe' };
      z.innerHTML = '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>' + esc(a.prenom) + '</strong> ' + esc((x.fait || '').replace(/^\w/, (m) => m.toLowerCase())) + ' <span class="doux">Tu peux fermer la page : la tour continue toute seule.</span></p></div>';
      return;
    }
    const ml = b.chaine.find((y) => y.id === 'mise_en_ligne');
    if (b.statut === 'en_ligne' && ml && ml.etat === 'en_cours') { z.innerHTML = '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Théo</strong> publie la boutique (une minute environ).</p></div>'; return; }
    if (b.statut === 'en_ligne' && !b.ventes && b.en_ligne) {
      z.innerHTML = '<div class="bandeau bleu"><p><strong>La boutique est en ligne, ventes fermées.</strong> Relis-la, ajuste ce qui doit l\'être, puis ouvre les ventes avec l\'interrupteur « Ventes fermées ».' + (b.vendeur_manque.length ? ' Il manque ' + esc(b.vendeur_manque.join(', ')) + ' pour les mentions légales : <a href="#/reglages">Réglages</a>.' : '') + '</p></div>';
      return;
    }
    z.innerHTML = '';
  }
  function majAlertes() {
    const b = S.b, z = $('#b-alertes');
    if (!z) return;
    // pendant la fabrication, l'équipe n'a pas fini : rien à vérifier encore
    const v = b.statut === 'fabrication' ? [] : (b.verifs || []).filter((x) => x.niveau !== 'conseil' || S.onglet === 'photos');
    const rose = b.statut === 'fabrication' ? [] : ((b.controle || {}).alertes || []).slice(0, 4);
    if (!v.length && !rose.length) { z.innerHTML = ''; return; }
    z.innerHTML = '<details class="alertes"' + (v.some((x) => x.niveau === 'bloquant') ? ' open' : '') + '><summary><span>À vérifier</span><span class="doux">' + (v.length + rose.length) + '</span></summary><ul>' +
      v.map((x) => '<li class="' + esc(x.niveau) + '">' + esc(x.texte) + '</li>').join('') +
      rose.map((x) => '<li class="rose"><strong>Rose :</strong> ' + esc(x) + '</li>').join('') + '</ul></details>';
  }

  /* ── le suivi : la page fait avancer la chaîne et suit la publication ── */
  function arreterPompe() { if (S.pompe) S.pompe.actif = false; S.pompe = null; if (S.veille) clearInterval(S.veille); S.veille = null; }
  function aSuivre(b) {
    if (!b) return false;
    const ml = b.chaine.find((x) => x.id === 'mise_en_ligne');
    const sp = b.studio_photo || {};
    return b.statut === 'fabrication' || !!b.prochaine || !!(ml && ml.etat === 'en_cours') || !!(b.publication && b.publication.en_cours) || sp.etat === 'prise' || sp.etat === 'controle' || ['demande', 'plan', 'usine', 'verifier'].indexOf((b.plateau || {}).etat) >= 0;
  }
  function demarrerSuivi() {
    const b = S.b;
    if (!aSuivre(b)) return;
    if (!S.veille) S.veille = setInterval(rafraichir, 5000);
    if (b.statut === 'fabrication' || b.prochaine) pomper(b.id);
  }
  async function rafraichir() {
    const b = S.b;
    if (!b || document.hidden) return;
    if (!aSuivre(b)) { clearInterval(S.veille); S.veille = null; charger().then(majCoquille).catch(() => null); return; }
    try { const r = await lire('boutique', { id: b.id }); if (S.b && S.b.id === r.boutique.id) appliquer(r.boutique); } catch (e) { /* le prochain essai */ }
    // la mise en ligne : la page demande où en est Vercel
    if (S.b && S.b.statut !== 'fabrication' && aSuivre(S.b) && !S.pompe) agir('avancer', { id: S.b.id }).then((r) => { if (S.b && S.b.id === r.boutique.id) appliquer(r.boutique); }).catch(() => null);
  }
  async function pomper(id) {
    if (S.pompe && S.pompe.id === id) return;
    const p = { id, actif: true };
    S.pompe = p;
    while (p.actif && S.pompe === p) {
      const b = S.b;
      if (!b || b.id !== id || (b.statut !== 'fabrication' && !b.prochaine)) break;
      const x = b.chaine.find((e) => e.id === (b.prochaine || b.etape)) || {};
      if (x.etat === 'erreur' || x.etat === 'bloque') break;
      try {
        const r = await agir('avancer', { id });
        if (!p.actif || S.pompe !== p) break;
        appliquer(r.boutique);
        if (!r.avance && !r.encore) await attendre(6000);
      } catch (e) { toast(e.message, 'ko'); await attendre(12000); }
    }
    if (S.pompe === p) S.pompe = null;
    if (S.b && S.b.id === id) { majChaine(); majBandeau(); }
    charger().then(majCoquille).catch(() => null);
  }

  /* ── l'aperçu ── */
  function signature(b) {
    const s = JSON.stringify([b.contenu, b.da, b.offre, b.images, b.marque, b.reglages, (b.produit || {}).variantes, b.vendeur_manque, S.apercu.page]);
    let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return String(h);
  }
  async function majApercu(force) {
    const b = S.b, zone = $('.apercu-zone');
    if (!b || !zone) return;
    $$('[data-appareil]', $('.apercu-barre')).forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.appareil === S.apercu.appareil)));
    zone.dataset.appareil = S.apercu.appareil;
    const sel = $('[data-page]');
    if (sel) {
      // (une maison : ses pages à elle, l'index, l'atelier, ses collections, son journal ; un produit : ses guides)
      const pm = (b.maison && b.maison.pages) || [];
      const gs = pm.length ? [] : (b.guides || []).filter((g) => g && g.slug);
      const cle = pm.map((x) => x.p).concat(gs.map((g) => g.slug)).join(',');
      if (sel.dataset.guides !== cle) {
        $$('option[data-guide]', sel).forEach((o) => o.remove());
        if (pm.length) sel.querySelector('option[value="accueil"]').insertAdjacentHTML('afterend', pm.map((x) => '<option data-guide value="' + esc(x.p) + '">' + esc(x.n) + '</option>').join(''));
        if (gs.length) sel.insertAdjacentHTML('beforeend', '<option data-guide value="guides">Guides : la liste</option>' + gs.map((g) => '<option data-guide value="guides/' + esc(g.slug) + '">Guide : ' + esc(g.titre) + '</option>').join(''));
        sel.dataset.guides = cle;
      }
      sel.value = S.apercu.page;
      if (sel.value !== S.apercu.page) { S.apercu.page = 'accueil'; sel.value = 'accueil'; }
    }
    const sig = signature(b);
    if (!force && sig === S.apercu.signature) { ajusterApercu(); return; }
    S.apercu.signature = sig;
    const attente = $('.apercu-attente', zone), f = $('iframe', zone);
    try {
      const r = await lire('apercu', { id: b.id, page: S.apercu.page });
      if (!S.b || S.b.id !== b.id) return;
      if (!r.html) { attente.hidden = false; attente.innerHTML = '<div><span class="pulse" aria-hidden="true"></span><p>' + esc(r.attente || 'L\'aperçu arrive bientôt.') + '</p></div>'; f.removeAttribute('srcdoc'); f.hidden = true; return; }
      attente.hidden = true; f.hidden = false;
      f.srcdoc = r.html;
      ajusterApercu();
    } catch (e) { attente.hidden = false; attente.textContent = e.message; }
  }
  function ajusterApercu() {
    const zone = $('.apercu-zone'), cadre = zone && $('.apercu-cadre', zone), f = zone && $('iframe', zone);
    if (!f) return;
    const mobile = S.apercu.appareil === 'mobile';
    const w = mobile ? 390 : 1280;
    const dispo = zone.clientWidth - (mobile ? 0 : 0);
    const k = Math.min(1, dispo / w);
    const h = zone.clientHeight;
    f.style.width = w + 'px';
    f.style.height = Math.round(h / k) + 'px';
    f.style.transform = 'scale(' + k + ')';
    cadre.style.width = Math.round(w * k) + 'px';
    cadre.style.height = h + 'px';
  }
  window.addEventListener('resize', () => ajusterApercu());
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data || e.data.comptoir !== 'page') return;
    S.apercu.page = String(e.data.page || 'accueil');
    majApercu();
  });

  /* ── les onglets d'édition ── */
  const ONGLETS = [['dossier', 'Dossier'], ['marque', 'Marque'], ['textes', 'Textes'], ['produit', 'Offre'], ['design', 'Design'], ['photos', 'Photos'], ['studio3d', 'Studio 3D'], ['pub', 'Pub et SEO'], ['videos', 'Vidéos'], ['reseaux', 'Réseaux'], ['reglages', 'Vente'], ['fournisseur', 'Fournisseur'], ['commandes', 'Commandes'], ['avis', 'Avis']];
  const ONGLETS_MAISON = [['maison', 'Produits'], ['dossier', 'Dossier'], ['marque', 'Marque'], ['design', 'Design'], ['pub', 'Pub et SEO'], ['videos', 'Vidéos'], ['reseaux', 'Réseaux'], ['reglages', 'Vente'], ['commandes', 'Commandes'], ['avis', 'Avis']];
  function onglets(b) { return b && b.genre === 'maison' ? ONGLETS_MAISON : b && b.maison_id ? ONGLETS.filter(([id]) => id !== 'marque' && id !== 'design') : ONGLETS; }
  function majOnglets() {
    const z = $('.onglets');
    if (!z) return;
    const liste = onglets(S.b);
    if (!liste.some(([id]) => id === S.onglet)) S.onglet = liste[0][0];
    z.innerHTML = liste.map(([id, nom]) => '<button type="button" role="tab" data-onglet="' + id + '" aria-selected="' + (S.onglet === id) + '">' + nom + (id === 'commandes' && S.b.commandes ? ' <span class="compte">' + S.b.commandes + '</span>' : '') + (id === 'fournisseur' && (S.b.appro || {}).attente ? ' <span class="compte" title="Commandes à passer au fournisseur">' + S.b.appro.attente + '</span>' : '') + (id === 'commandes' && S.b.retractations ? ' <span class="compte rouge" title="Rétractations à traiter">' + S.b.retractations + '</span>' : '') + (id === 'reseaux' && (S.b.reseaux || {}).attente ? ' <span class="compte" title="Publications programmées">' + S.b.reseaux.attente + '</span>' : '') + (id === 'avis' && S.b.avis_a_lire ? ' <span class="compte rouge" title="Avis à lire avant publication">' + S.b.avis_a_lire + '</span>' : '') + '</button>').join('');
  }
  function majPanneau() {
    const z = $('#panneau'), b = S.b;
    if (!z || !b) return;
    S.sale = false;
    const pret = b.contenu && b.contenu.titre_produit;
    if (S.onglet === 'maison') { z.innerHTML = panneauMaison(b); compterAssort(); }
    else if (S.onglet === 'dossier') z.innerHTML = panneauDossier(b);
    else if (S.onglet === 'marque') z.innerHTML = panneauMarque(b);
    else if (S.onglet === 'pub') { z.innerHTML = panneauPub(b); chargerAudience(b); }
    else if (S.onglet === 'videos') z.innerHTML = panneauVideos(b);
    else if (S.onglet === 'reseaux') z.innerHTML = panneauReseaux(b);
    else if (S.onglet === 'fournisseur') z.innerHTML = panneauFournisseur(b);
    else if (S.onglet === 'textes') z.innerHTML = pret ? panneauTextes(b) : attenteEquipe('Basile écrit les textes après la marque et le SEO.');
    else if (S.onglet === 'produit') z.innerHTML = b.offre && b.offre.prix ? panneauProduit(b) : attenteEquipe('Nils lit le produit, puis Ava fixe l\'offre.');
    else if (S.onglet === 'design') z.innerHTML = b.da && b.da.direction ? panneauDesign(b) : attenteEquipe('Salomé pose la charte après la plateforme de marque et le nom.');
    else if (S.onglet === 'photos') z.innerHTML = panneauPhotos(b);
    else if (S.onglet === 'studio3d') { z.innerHTML = panneau3d(b); montrerModele3d(b); }
    else if (S.onglet === 'reglages') z.innerHTML = panneauVente(b);
    else if (S.onglet === 'commandes') { z.innerHTML = '<div class="chargement">Chargement…</div>'; lire('commandes', { id: b.id }).then((r) => { if (S.onglet === 'commandes' && S.b && S.b.id === b.id) { S.retractations = r.retractations || []; z.innerHTML = blocRetractations(S.retractations, true) + tableCommandes(r.commandes, true); } }).catch((e) => { z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }); }
    else if (S.onglet === 'avis') { z.innerHTML = '<div class="chargement">Chargement…</div>'; chargerAvis(b.id); }
    if (S.onglet === 'design') chargerPolices();
    majAlertes();
  }

  /* ── l'onglet Avis : les avis des clients (achat vérifié), leur publication, la réponse de la boutique ── */
  const AVIS_STATUT = { publie: ['vert', 'Publié'], a_verifier: ['jaune', 'À lire'], refuse: ['gris', 'Non publié'] };
  const etoilesTexte = (n) => '<span class="av-etoiles" role="img" aria-label="' + n + ' sur 5">' + '★'.repeat(n) + '<span>' + '★'.repeat(5 - n) + '</span></span>';
  async function chargerAvis(id) {
    try { const r = await lire('avis', { id }); S.avis = { id, d: r.avis, boite: r.boite }; if (S.onglet === 'avis' && S.b && S.b.id === id) rendreAvis(); }
    catch (e) { const z = $('#panneau'); if (z && S.onglet === 'avis') z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }
  function rendreAvis() {
    const z = $('#panneau'), a = (S.avis || {}).d;
    if (!z || !a) return;
    let h = '<div class="formulaire avis-pro"><h3 class="titre-bloc">Les avis des clients</h3>' +
      '<p class="petit doux">Seul un client qui a acheté peut donner un avis : il reçoit un lien personnel par email, ' + a.delai_jours + ' jours après la livraison. Un avis par commande, aucune contrepartie. Les avis paraissent sur la boutique dès leur dépôt, bons ou moins bons ; seuls ceux qui contiennent un lien, des coordonnées ou un mot grossier t\'attendent ici.</p>' +
      '<label class="interrupteur"><input type="checkbox" data-av-demande' + (a.demande ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Demander un avis par email après la livraison <span class="doux">(toutes tes boutiques, un seul email par commande, jamais de relance)</span></span></label>' +
      (!S.avis.boite ? '<p class="petit rouge-texte">La boîte mail de la tour n\'est pas branchée : aucune demande d\'avis ne peut partir.</p>' : '') +
      '<div class="av-chiffres">' + [['Demandés', a.demandes], ['Déposés', a.deposes], ['Publiés', a.publies], ['Note moyenne', a.moyenne != null ? String(a.moyenne).replace('.', ',') + ' sur 5' : 'pas encore']].map(([l, v]) => '<div><span class="doux petit">' + l + '</span><strong>' + esc(v) + '</strong></div>').join('') + '</div>';
    if (!a.liste.length) h += '<div class="vide"><p>Pas encore d\'avis.' + (a.demande ? ' Les premiers arriveront quelques jours après les premières livraisons.' : ' Allume la demande d\'avis pour que tes clients reçoivent leur lien.') + '</p></div>';
    else h += '<ul class="av-liste">' + a.liste.map((x) => { const st = AVIS_STATUT[x.statut] || ['gris', x.statut]; return '<li class="av-carte" data-avis="' + x.id + '"><div class="av-tete">' + etoilesTexte(x.note) + '<strong>' + esc(x.auteur || '') + '</strong><span class="pill ' + st[0] + '">' + st[1] + '</span>' + (x.commande ? '<span class="doux petit mono">' + esc(x.commande) + '</span>' : '') + '</div>' +
      (x.texte ? '<p class="av-texte">' + esc(x.texte).replace(/\n/g, '<br>') + '</p>' : '<p class="doux petit">Sans commentaire.</p>') +
      '<p class="doux petit">Déposé ' + esc(quand(x.depose_le)) + (x.modifie_le ? ' · modifié ' + esc(quand(x.modifie_le)) : '') + (x.statut === 'a_verifier' && x.signal ? ' · retenu : ' + esc(x.signal) : '') + (x.statut === 'refuse' && x.motif ? ' · ' + esc(x.motif) : '') + '</p>' +
      (x.statut !== 'refuse' ? '<details class="av-details"' + (x.reponse ? ' open' : '') + '><summary>' + (x.reponse ? 'Ta réponse publique' : 'Répondre en public') + '</summary><form data-form="av-repondre" data-id="' + x.id + '" class="av-reponse" data-sans-sale><label class="champ"><span class="sr-only">Ta réponse, visible sous l\'avis</span><textarea name="texte" rows="3" maxlength="800" placeholder="Visible sous l\'avis, sur la boutique.">' + esc(x.reponse || '') + '</textarea></label><button class="btn petit" type="submit">' + (x.reponse ? 'Mettre à jour' : 'Publier la réponse') + '</button></form></details>' : '') +
      '<div class="av-gestes">' + (x.statut !== 'publie' ? '<button type="button" class="btn petit noir" data-action="av-publier" data-id="' + x.id + '">Publier</button>' : '') +
      (x.statut !== 'refuse' ? '<label class="champ av-motif"><span class="sr-only">Motif</span><select data-av-motif="' + x.id + '"><option value="">' + (x.statut === 'publie' ? 'Retirer pour ce motif…' : 'Refuser pour ce motif…') + '</option>' + Object.keys(a.motifs).map((k) => '<option value="' + k + '">' + esc(a.motifs[k].charAt(0).toUpperCase() + a.motifs[k].slice(1)) + '</option>').join('') + '<option value="__supprimer">Suppression demandée par son auteur</option></select></label>' : '') + '</div></li>'; }).join('') + '</ul>';
    z.innerHTML = h + (S.b && S.b.url ? '<p class="petit"><a href="' + esc(S.b.url) + 'avis/" target="_blank" rel="noopener">Voir la page « Avis clients » de la boutique</a></p>' : '') + '<p class="petit doux">Un avis ne se refuse ni ne se retire parce qu\'il est négatif : seulement pour un des motifs de la liste, et son auteur reçoit ce motif par email. La page « Avis clients » de la boutique explique ces règles aux visiteurs (c\'est une obligation du Code de la consommation).</p></div>';
  }
  async function agirAvis(op, corps, okTexte) {
    try { const r = await agir(op, corps); S.avis.d = r.avis; if (S.b) S.b.avis_a_lire = r.avis.a_verifier; majOnglets(); rendreAvis(); toast(typeof okTexte === 'function' ? okTexte(r) : okTexte, 'ok'); }
    catch (x) { toast(x.message, 'ko'); }
  }
  function attenteEquipe(t) { return '<div class="vide"><span class="pulse" aria-hidden="true"></span><p>' + esc(t) + '</p></div>'; }
  function barreEnregistrer(action) { return '<div class="barre-enregistrer"><span class="doux" data-etat-sauve>Modifications non enregistrées</span><button type="button" class="btn" data-action="annuler-edition">Annuler</button><button type="button" class="btn noir" data-action="' + action + '">Enregistrer</button></div>'; }

  // Textes : chaque champ écrit par Basile, au même chemin que dans la boutique
  function champsTextes(c) {
    const g = [];
    const T = (champ, label, max, type) => ({ champ, label, max, type: type || 'ligne' });
    g.push({ titre: 'L\'essentiel', champs: [T('titre_produit', 'Titre du produit', 70), T('accroche', 'Accroche', 130, 'long'), T('puces', 'Points forts (un par ligne)', 70, 'liste'), T('description', 'Description', 900, 'long')] });
    g.push({ titre: 'Ouverture', champs: [T('hero.surtitre', 'Surtitre', 40), T('hero.titre', 'Titre', 80), T('hero.texte', 'Texte', 200, 'long')] });
    const bi = ((c.benefices || {}).items || []);
    g.push({ titre: 'Bénéfices', champs: [T('benefices.titre', 'Titre', 90), T('benefices.texte', 'Texte', 200, 'long')].concat(bi.flatMap((x, i) => [T('benefices.items.' + i + '.titre', 'Bénéfice ' + (i + 1), 60), T('benefices.items.' + i + '.texte', 'Texte ' + (i + 1), 200, 'long')])) });
    g.push({ titre: 'Détails', champs: (c.details || []).flatMap((x, i) => [T('details.' + i + '.titre', 'Détail ' + (i + 1), 90), T('details.' + i + '.texte', 'Texte ' + (i + 1), 360, 'long')]) });
    g.push({ titre: 'Avant / après', champs: [T('comparaison.titre', 'Titre', 90), T('comparaison.sans', 'Sans (un par ligne)', 120, 'liste'), T('comparaison.avec', 'Avec (un par ligne)', 120, 'liste')] });
    g.push({ titre: 'Mode d\'emploi', champs: [T('etapes.titre', 'Titre', 90)].concat(((c.etapes || {}).items || []).flatMap((x, i) => [T('etapes.items.' + i + '.titre', 'Étape ' + (i + 1), 40), T('etapes.items.' + i + '.texte', 'Texte ' + (i + 1), 160, 'long')])) });
    g.push({ titre: 'Questions fréquentes', champs: (c.faq || []).flatMap((x, i) => [T('faq.' + i + '.q', 'Question ' + (i + 1), 140), T('faq.' + i + '.r', 'Réponse ' + (i + 1), 600, 'long')]) });
    g.push({ titre: 'Fin de page', champs: [T('manifeste', 'Phrase de marque', 140, 'long'), T('garantie.titre', 'Garantie, titre', 60), T('garantie.texte', 'Garantie, texte', 240, 'long'), T('cta_final.titre', 'Dernier appel, titre', 90), T('cta_final.texte', 'Dernier appel, texte', 240, 'long')] });
    g.push({ titre: 'Google et les IA', champs: [T('seo.titre', 'Titre de la page', 70), T('seo.description', 'Description', 170, 'long')] });
    return g.filter((x) => x.champs.length);
  }
  function valeurDe(c, champ) { return champ.split('.').reduce((o, k) => (o == null ? undefined : o[/^\d+$/.test(k) ? Number(k) : k]), c); }
  function panneauTextes(b) {
    return '<form data-form="textes" class="formulaire">' + champsTextes(b.contenu).map((g, gi) => '<details class="groupe"' + (gi === 0 ? ' open' : '') + '><summary>' + esc(g.titre) + '</summary>' + g.champs.map((f) => {
      const v = valeurDe(b.contenu, f.champ);
      const val = Array.isArray(v) ? v.join('\n') : (v == null ? '' : String(v));
      const id = 'c-' + f.champ.replace(/\./g, '-');
      const attr = ' id="' + id + '" data-champ="' + esc(f.champ) + '" data-type="' + f.type + '"' + (f.type !== 'liste' ? ' maxlength="' + f.max + '"' : '');
      return '<label class="champ" for="' + id + '"><span>' + esc(f.label) + (f.type !== 'liste' ? ' <em class="compteur">' + val.length + '/' + f.max + '</em>' : '') + '</span>' +
        (f.type === 'ligne' ? '<input' + attr + ' value="' + esc(val) + '">' : '<textarea' + attr + ' rows="' + (f.type === 'liste' ? Math.max(3, (v || []).length + 1) : Math.min(8, Math.max(2, Math.ceil(val.length / 60)))) + '">' + esc(val) + '</textarea>') + '</label>';
    }).join('') + '</details>').join('') + '</form>';
  }
  async function enregistrerTextes() {
    const b = S.b, out = [];
    $$('[data-champ]', $('#panneau')).forEach((el) => {
      const v = valeurDe(b.contenu, el.dataset.champ);
      if (el.dataset.type === 'liste') { const nv = el.value.split('\n').map((x) => x.trim()).filter(Boolean); if (JSON.stringify(nv) !== JSON.stringify(v || [])) out.push({ champ: el.dataset.champ, valeur: nv }); }
      else if (el.value !== (v == null ? '' : String(v))) out.push({ champ: el.dataset.champ, valeur: el.value });
    });
    if (!out.length) { S.sale = false; majPanneau(); return; }
    return sauver({ contenu: out }, 'Textes enregistrés');
  }

  // Produit et prix : la fiche de Nils, l'offre d'Ava, ce qui reste par vente
  function douane(b) { return /chine|china|cn\b|hong|asie|hors ue|hors union/i.test(String(((b.produit || {}).livraison || {}).depuis || '')) ? 3 : 0; }
  function lotsDe(prix, lots) {
    const psy = (v) => { let p = Math.floor(v) + 0.9; if (p > v + 1e-9) p -= 1; return arrondi(p); };
    const out = [], vus = new Set();
    (lots && lots.length ? lots : [{ quantite: 1, remise_pct: 0 }]).forEach((l) => {
      const q = Math.max(1, Math.min(10, Math.round(Number(l.quantite) || 1))); if (vus.has(q)) return; vus.add(q);
      const brut = arrondi(prix * q), pct = Math.max(0, Math.min(40, Number(l.remise_pct) || 0));
      let total = q === 1 || !pct ? brut : psy(brut * (1 - pct / 100)); if (total > brut || total <= 0) total = brut;
      out.push({ q, total, unit: arrondi(total / q), eco: arrondi(brut - total) });
    });
    if (!out.some((l) => l.q === 1)) out.unshift({ q: 1, total: prix, unit: prix, eco: 0 });
    return out.sort((a, c) => a.q - c.q);
  }
  function calculMarge(b, prix) {
    // les mêmes formules que la tour (lib/comptoir/economie.js) : coût rendu (port, droit de douane, TVA d'import), Stripe, emballage
    const base = ((b.offre || {}).economie || {}).base;
    if (base) {
      const droit = base.hors_ue ? 3 : 0, tvaImport = base.hors_ue && !base.assujetti ? (base.achat + base.port + droit) * 0.2 : 0, tvaVente = base.assujetti ? prix - prix / 1.2 : 0;
      const stripe = prix * 0.015 + 0.25, emballage = 0.4, reste = prix - tvaVente - base.achat - base.port - droit - tvaImport - stripe - emballage;
      return { cout: base.achat, port: base.port, douane: droit, tva: arrondi(tvaImport + tvaVente), stripe: arrondi(stripe), emballage, reste: arrondi(reste), roas: reste > 0 ? Math.round(prix / reste * 100) / 100 : null, complet: true };
    }
    const cout = Number((b.produit || {}).cout_estime_eur) || 0, d = douane(b);
    const stripe = arrondi(prix * 0.015 + 0.25);
    return { cout, douane: d, stripe, reste: arrondi(prix - cout - d - stripe) };
  }
  function panneauProduit(b) {
    const f = b.produit || {}, o = b.offre || {}, l = o.livraison || {};
    const m = calculMarge(b, o.prix);
    const lots = (o.lots && o.lots.length ? o.lots : [{ quantite: 1, remise_pct: 0 }]).concat([{ quantite: '', remise_pct: '' }]).slice(0, 3);
    return '<form data-form="produit" class="formulaire">' +
      '<div class="fiche"><div class="fiche-ligne"><span class="doux">Produit</span><strong>' + esc(f.nom_generique || '') + '</strong></div>' +
      (f.categorie ? '<div class="fiche-ligne"><span class="doux">Catégorie</span><span>' + esc(f.categorie) + '</span></div>' : '') +
      '<div class="fiche-ligne"><span class="doux">Coût d\'achat</span><span class="mono">' + (f.cout_estime_eur ? eur(f.cout_estime_eur) : 'inconnu') + '</span></div>' +
      (f.fournisseur ? '<div class="fiche-ligne"><span class="doux">Fournisseur (Sami)</span><span><a href="' + esc(f.fournisseur.url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.fournisseur.nom) + '</a>' + (f.fournisseur.verifie ? ' <span class="pill bleu">prix API</span>' : '') + ' · rendu <span class="mono">' + eur(f.fournisseur.cout_rendu) + '</span></span></div>' : '') +
      '<div class="fiche-ligne"><span class="doux">Expédié depuis</span><span>' + esc(({ chine: 'Chine', ue: 'Union européenne', france: 'France' })[(f.livraison || {}).depuis] || 'inconnu') + '</span></div>' +
      (b.source.lien ? '<div class="fiche-ligne"><span class="doux">Source</span><a href="' + esc(b.source.lien) + '" target="_blank" rel="noopener noreferrer" class="ellipse">' + esc(b.source.lien.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)) + '</a></div>' : '') +
      ((f.points_vigilance || []).length ? '<div class="fiche-bloc"><span class="doux">Points de vigilance (Nils)</span><ul>' + f.points_vigilance.slice(0, 5).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '') + '</div>' +
      '<h3 class="titre-bloc">Prix</h3><div class="grille-2"><label class="champ"><span>Prix de vente (TTC)</span><div class="avec-unite"><input name="prix" type="number" step="0.1" min="1" max="5000" value="' + esc(o.prix) + '"><span>€</span></div></label>' +
      '<div class="marge" data-marge>' + vueMarge(m, o.prix) + '</div></div>' +
      (o.justification_prix ? '<p class="petit doux">Ava : ' + esc(o.justification_prix) + '</p>' : '') + blocEconomie(b) +
      '<h3 class="titre-bloc">Lots</h3><p class="petit doux">Des lots seulement si on en achète plusieurs (cadeau, famille, consommable). Le total est arrondi à ,90 et la remise affichée est la vraie.</p><div class="lots">' +
      lots.map((x, i) => '<div class="lot-ligne"><label><span class="sr">Quantité</span><input type="number" min="1" max="5" step="1" name="lot_q_' + i + '" value="' + esc(x.quantite) + '" placeholder="Qté"' + (i === 0 ? ' readonly' : '') + '></label><span class="doux">produits, remise</span><label><span class="sr">Remise</span><div class="avec-unite"><input type="number" min="0" max="35" step="1" name="lot_r_' + i + '" value="' + esc(x.remise_pct) + '" placeholder="0"' + (i === 0 ? ' readonly' : '') + '><span>%</span></div></label><span class="lot-total mono" data-lot-total="' + i + '"></span></div>').join('') + '</div>' +
      blocVariantesVente(b) +
      '<h3 class="titre-bloc">Livraison</h3><div class="grille-2"><label class="case"><input type="checkbox" name="gratuite"' + (l.gratuite ? ' checked' : '') + '> Livraison offerte</label><label class="champ" data-si-payante' + (l.gratuite ? ' hidden' : '') + '><span>Frais de port</span><div class="avec-unite"><input name="port" type="number" step="0.1" min="0" max="100" value="' + esc(l.prix || 0) + '"><span>€</span></div></label></div>' +
      '<div class="grille-2"><label class="champ"><span>Délai de transport, au plus tôt</span><div class="avec-unite"><input name="delai_min" type="number" min="1" max="30" value="' + esc(l.delai_min) + '"><span>jours ouvrés</span></div></label><label class="champ"><span>Au plus tard</span><div class="avec-unite"><input name="delai_max" type="number" min="1" max="45" value="' + esc(l.delai_max) + '"><span>jours ouvrés</span></div></label></div>' +
      '<p class="petit doux">S\'y ajoute la préparation (onglet Vente). Annonce un délai prudent : un colis en retard coûte plus cher qu\'un délai long.</p>' +
      ((o.idees_contenu || []).length ? '<h3 class="titre-bloc">Idées de vidéos (Ava)</h3><ol class="idees">' + o.idees_contenu.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol><p class="petit doux">Kenza les tournera à la mission suivante. En attendant, tu peux les filmer toi-même.</p>' : '') +
      '</form>';
  }
  // Ce que la boutique vend de la fiche du fournisseur : un autre modèle glissé dans la fiche se décoche ; un lot, une
  // version sans ampoule et une prise d'un autre pays sortent d'office (Allumo, 22 déc.)
  const RAISON_HV = { lot: 'lot du fournisseur : la boutique vend ses propres lots', sans_source: 'sans ampoule : jamais vendue', prise: 'prise d\'un autre pays', autre_modele: 'un autre modèle, selon Nils', autre: 'non vendue' };
  function blocVariantesVente(b) {
    const gs = (b.variantes_vente || []).filter((g) => g.valeurs.length > 1);
    if (!gs.length) return '';
    return '<h3 class="titre-bloc">Ce que la boutique vend</h3><p class="petit doux">Décoche ce qui n\'est pas ce produit (un autre modèle glissé dans la fiche du fournisseur) : le client ne peut plus le choisir. Chaque option garde au moins un choix.</p>' +
      gs.map((g) => '<fieldset class="hv-groupe"><legend>' + esc(g.option) + '</legend>' + g.valeurs.map((v) => '<label class="case' + (v.choix ? '' : ' doux') + '"><input type="checkbox" data-hv="' + esc(g.option) + '" value="' + esc(v.nom) + '"' + (v.vendue ? ' checked' : '') + (v.choix ? '' : ' disabled') + '> <span>' + esc(v.nom) + (v.raison && RAISON_HV[v.raison] ? ' <small class="doux">(' + esc(RAISON_HV[v.raison]) + ')</small>' : '') + '</span></label>').join('') + '</fieldset>').join('');
  }
  function vueMarge(m, prix) {
    if (m.complet) return '<span class="doux petit">Marge avant la pub</span><strong class="mono ' + (m.reste < 8 ? 'rouge-texte' : '') + '">' + eur(m.reste) + '</strong><span class="petit doux">' + eur(prix) + ' − produit ' + eur(m.cout) + ' − port ' + eur(m.port) + (m.douane ? ' − douane ' + eur(m.douane) : '') + (m.tva ? ' − TVA ' + eur(m.tva) : '') + ' − Stripe ' + eur(m.stripe) + ' − emballage ' + eur(m.emballage) + '</span><span class="petit">ROAS de rentabilité : <strong class="mono">' + (m.roas ? String(m.roas).replace('.', ',') : 'perte') + '</strong></span>';
    return '<span class="doux petit">Reste par vente, avant la pub</span><strong class="mono ' + (m.reste < 8 ? 'rouge-texte' : '') + '">' + eur(m.reste) + '</strong><span class="petit doux">' + eur(prix) + ' − achat ' + eur(m.cout) + (m.douane ? ' − douane UE ' + eur(m.douane) : '') + ' − Stripe ' + eur(m.stripe) + (m.cout ? '' : ' (coût d\'achat inconnu)') + '</span>';
  }
  const pctE = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',') + ' %';
  // les pièces qu'une campagne laisse de côté (la pub ne paie pas leur vente) et le mot de la tour
  const horsCampagne = (g) => (g.avertissement ? '<p class="petit rouge-texte">' + esc(g.avertissement) + '</p>' : '') +
    ((g.exclues || []).length ? '<p class="petit doux">Hors campagne, la pub ne paie pas leur vente : ' + g.exclues.map((x) => esc(x.nom) + (x.prix_rentable ? ' (rentable dès ' + eur(x.prix_rentable) + ')' : '')).join(' ; ') + '. Elles vivent du trafic gratuit.</p>' : '');
  function blocEconomie(b) {
    const e = (b.offre || {}).economie;
    if (!e) return '';
    const V = { rentable: ['vert', 'Rentable au scénario moyen'], serre: ['jaune', 'Serré : rentable si la pub marche bien'], difficile: ['rouge', 'Difficile : la marge ne couvre pas une pub moyenne'], perte: ['rouge', 'Chaque vente perd de l\'argent'] }[e.verdict] || ['', e.verdict];
    const val = (x) => '<strong class="mono' + (x < 0 ? ' rouge-texte' : '') + '">' + eur(x) + '</strong>';
    return '<h3 class="titre-bloc">La publicité, en chiffres</h3><p><span class="pill ' + V[0] + '">' + esc(V[1]) + '</span></p>' +
      '<div class="scenarios">' + e.scenarios.map((x) => '<div class="scenario"><b>' + esc(x.nom.replace(/^\w/, (m) => m.toUpperCase())) + '</b><small>' + String(x.conversion).replace('.', ',') + ' % des visiteurs achètent, ' + eur(x.cpc) + ' le clic</small>' +
        '<span>Pub par vente</span>' + val(x.cpa) + '<span>Reste par vente</span>' + val(x.benefice_vente) + '<span>Par jour</span>' + val(x.benefice_jour) + '</div>').join('') + '</div>' +
      (e.seuil_conversion ? '<p class="petit">La pub se paie si au moins <strong>' + pctE(e.seuil_conversion) + '</strong> des visiteurs achètent ; une boutique neuve en convertit plutôt <strong>' + pctE(e.conversion_attendue) + '</strong> à ce prix.' + (e.verdict === 'difficile' ? ' Cette pièce vivra du trafic gratuit : les campagnes payantes la laissent de côté.' : '') + '</p>' : '') +
      (e.verdict === 'perte' ? '<p class="petit rouge-texte">La tour ne met pas en vente une pièce à perte' + (e.prix_sans_perte ? ' : sans perte dès ' + eur(e.prix_sans_perte) : '') + '.</p>' : '') +
      '<p class="petit doux">Pour ' + eur(e.hypotheses.budget_jour) + ' de pub par jour. ' + (e.prix_rentable_moyen ? 'Prix rentable au scénario moyen : <strong>' + eur(e.prix_rentable_moyen) + '</strong>. ' : '') + 'Les lots montent le panier sans payer plus de pub.</p>';
  }
  function majCalculsProduit() {
    const f = $('[data-form="produit"]'), b = S.b;
    if (!f || !b) return;
    const prix = Number(f.prix.value) || 0;
    const z = $('[data-marge]', f); if (z) z.innerHTML = vueMarge(calculMarge(b, prix), prix);
    const lots = [0, 1, 2].map((i) => ({ quantite: f['lot_q_' + i] && f['lot_q_' + i].value, remise_pct: f['lot_r_' + i] && f['lot_r_' + i].value })).filter((x) => Number(x.quantite) >= 1);
    const calc = lotsDe(prix, lots);
    [0, 1, 2].forEach((i) => { const q = Number(f['lot_q_' + i] && f['lot_q_' + i].value); const x = calc.find((y) => y.q === q); const el = $('[data-lot-total="' + i + '"]', f); if (el) el.textContent = x ? eur(x.total) + (x.eco ? ' (−' + eur(x.eco) + ')' : '') : ''; });
    const p = $('[data-si-payante]', f); if (p) p.hidden = f.gratuite.checked;
  }
  async function enregistrerProduit() {
    const f = $('[data-form="produit"]');
    const lots = [0, 1, 2].map((i) => ({ quantite: Number(f['lot_q_' + i].value), remise_pct: Number(f['lot_r_' + i].value) || 0 })).filter((x) => x.quantite >= 1);
    const offre = { prix: Number(f.prix.value), lots, livraison: { gratuite: f.gratuite.checked, prix: Number(f.port.value) || 0, delai_min: Number(f.delai_min.value), delai_max: Number(f.delai_max.value) } };
    // (les variantes décochées ne se vendent plus ; une option sans aucun choix coché ne part pas)
    const cases = $$('input[data-hv]', f);
    if (cases.length) {
      const vide = Array.from(new Set(cases.map((x) => x.getAttribute('data-hv')))).find((o) => !cases.some((x) => x.getAttribute('data-hv') === o && x.checked));
      if (vide) { toast('Garde au moins un choix pour « ' + vide + ' ».', 'ko'); return false; }
      offre.hors_vente = cases.filter((x) => !x.disabled && !x.checked).map((x) => x.getAttribute('data-hv') + ' : ' + x.value);
    }
    return sauver({ offre }, 'Offre enregistrée');
  }

  // Design : la direction artistique (la vitrine ne change pas, seuls la palette, les polices et les formes changent)
  let policesChargees = false;
  function chargerPolices() {
    if (policesChargees || !S.d) return;
    policesChargees = true;
    const vus = new Set(), regles = [];
    S.d.directions.forEach((d) => (d.polices || []).forEach((p) => { if (vus.has(p.fichier)) return; vus.add(p.fichier); regles.push('@font-face{font-family:"' + p.famille + '";src:url(' + API + '?op=police&f=' + encodeURIComponent(p.fichier) + ') format("woff2");font-weight:' + (p.poids || '400') + ';' + (p.etirement ? 'font-stretch:' + p.etirement + ';' : '') + 'font-display:swap}'); }));
    const st = document.createElement('style'); st.textContent = regles.join(''); document.head.appendChild(st);
  }
  function panneauDesign(b) {
    const da = b.da;
    return '<form data-form="design" class="formulaire">' + (da.raison ? '<p class="petit doux">Léna : ' + esc(da.raison) + '</p>' : '') +
      '<div class="directions">' + S.d.directions.map((d) => {
        const p = d.palette, pol = d.polices || [];
        const titre = pol[0] ? pol[0].famille : 'serif', texte = (pol.find((x, i) => i > 0 && x.famille !== titre) || pol[0] || { famille: 'sans-serif' }).famille;
        return '<label class="direction' + (d.id === da.direction ? ' choisie' : '') + '"><input type="radio" name="direction" value="' + esc(d.id) + '"' + (d.id === da.direction ? ' checked' : '') + '>' +
          '<span class="direction-apercu" style="background:' + esc(p.fond) + ';color:' + esc(p.encre) + '"><span class="direction-titre" style="font-family:\'' + esc(titre) + '\',serif">' + esc(b.nom || 'Aa') + '</span><span class="direction-texte" style="font-family:\'' + esc(texte) + '\',sans-serif">Ajouter au panier</span><span class="direction-pastilles"><i style="background:' + esc(p.encre) + '"></i><i style="background:' + esc(d.id === da.direction ? da.palette.accent : p.accent) + '"></i><i style="background:' + esc(p.surface) + '"></i></span></span>' +
          '<span class="direction-nom"><strong>' + esc(d.nom) + '</strong><span class="petit doux">' + esc(d.pitch) + '</span></span></label>';
      }).join('') + '</div>' +
      '<div class="grille-2"><label class="champ"><span>Couleur d\'accent</span><div class="couleur"><input type="color" name="accent" value="' + esc(da.palette.accent) + '"><input type="text" name="accent_texte" value="' + esc(da.palette.accent) + '" maxlength="7" pattern="#[0-9a-fA-F]{6}"></div><small>Ajustée si besoin pour rester lisible (contraste vérifié).</small></label>' +
      '<label class="champ"><span>Ouverture de la page</span><select name="hero"><option value="galerie"' + (da.hero === 'galerie' ? ' selected' : '') + '>Galerie et achat côte à côte</option><option value="immersif"' + (da.hero === 'immersif' ? ' selected' : '') + '>Photo d\'ambiance en plein écran</option><option value="editorial"' + (da.hero === 'editorial' ? ' selected' : '') + '>Grand titre, façon magazine</option></select><small>Le plein écran demande une photo d\'ambiance (rôle « ambiance » dans Photos).</small></label></div>' +
      '<div class="grille-2"><label class="champ"><span>Nom de la marque</span><input name="marque_nom" maxlength="30" value="' + esc((b.marque || {}).nom || '') + '"></label><label class="champ"><span>Slogan</span><input name="slogan" maxlength="70" value="' + esc((b.marque || {}).slogan || '') + '"></label></div>' +
      (b.publie_le ? '<p class="petit doux">L\'adresse de la boutique ne change pas avec le nom (elle est déjà en ligne).</p>' : '') + '</form>';
  }
  async function enregistrerDesign() {
    const f = $('[data-form="design"]');
    const accent = /^#[0-9a-f]{6}$/i.test(f.accent_texte.value) ? f.accent_texte.value : f.accent.value;
    return sauver({ da: { direction: (f.querySelector('input[name="direction"]:checked') || {}).value, accent, hero: f.hero.value, polices: (S.b.da || {}).polices }, marque: { nom: f.marque_nom.value, slogan: f.slogan.value } }, 'Design enregistré');
  }

  // Photos : l'ordre, celles qu'on garde, leur rôle
  const ROLES = { produit: 'Produit', ambiance: 'Ambiance', detail: 'Détail', schema: 'Schéma', taille: 'Taille', ecarte: 'Écartée' };
  // Iris, le studio photo : le vrai produit mis en scène, chaque image contrôlée contre les vraies photos
  const PLACE_STUDIO = { ouverture: 'Ouverture', pose: 'Posé', usage: 'En main', benefice: 'Bénéfice', moment: 'Moment', large: 'Bandeau', detail: 'Gros plan', nettoyage: 'Sans texte' };
  const ETAT_PLAN = { a_envoyer: ['gris', 'À faire'], attente: ['gris', 'Chez fal'], a_controler: ['bleu', 'À contrôler'], garde: ['vert', 'Gardée'], ecarte: ['rouge', 'Écartée'], echec: ['rouge', 'Ratée'] };
  const prixStudio = (s) => Math.min(Number(s.plafond) || 6, Number(s.devis_defaut) || 3.45);
  // Les plateaux : le vrai produit détouré et posé dans un décor de studio aux couleurs de la marque, sans rien payer
  function blocPlateau(b) {
    if (b.genre === 'maison') return '';
    const p = b.plateau || {}, L = b.liens || {}, vues = (b.images || []).filter((i) => i.plateau), actif = ['demande', 'plan', 'usine', 'verifier'].indexOf(p.etat) >= 0;
    let h = '<div class="rx-bloc plateaux"><h3 class="titre-bloc">Le vrai produit, dans son décor</h3>' +
      '<p class="petit doux">Iris choisit la meilleure vraie photo, l\'usine détoure le produit au pixel près et le pose dans un décor construit en 3D aux couleurs de la marque. Une lampe se rend deux fois, éteinte et allumée : l\'interrupteur de la boutique passe de l\'une à l\'autre. Rien n\'est inventé par une IA et il n\'y a rien à payer à fal.</p>';
    if (actif) h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Iris</strong> ' + (p.etat === 'usine' ? 'a lancé l\'usine : ' + (p.prevues || 0) + ' vues en préparation, ' + (p.parties || 0) + ' partie(s) sur 4 prêtes (5 à 15 minutes).' : p.etat === 'verifier' ? 'a reçu les vues, Salomé les compare au vrai produit.' : 'regarde les photos et prépare le plan.') + '</p></div>';
    else if (p.etat === 'pret') h += '<div class="bandeau vert"><p><strong>' + vues.length + ' vue' + (vues.length > 1 ? 's' : '') + ' du vrai produit sur la boutique.</strong>' + (p.points ? ' ' + p.points + ' détails montrés du doigt.' : '') + '</p></div>';
    else if (p.etat === 'impossible') h += '<div class="bandeau jaune"><p><strong>Pas de vue pour ce produit.</strong> ' + esc(p.raison || '') + ' Ajoute une photo où il est entier et net, puis relance.</p></div>';
    else if (p.etat === 'erreur') h += '<div class="bandeau rouge"><p>' + esc(p.erreur || 'L\'usine s\'est arrêtée.') + '</p></div>';
    if (vues.length) h += '<div class="studio-plans">' + vues.map((i) => '<figure class="studio-plan garde"><div class="studio-img">' + (L[i.chemin] ? '<img src="' + esc(L[i.chemin]) + '" alt="" loading="lazy">' : '') + '</div><figcaption><strong>' + esc({ large: 'Grande image', pose: 'Posé', signature: 'Signature', variante: 'Autre modèle', histoire: 'Histoire' }[i.plateau.place] || i.plateau.place) + (i.plateau.moment === 'soir' ? ', le soir' : '') + '</strong>' + (i.plateau.valeur ? '<span class="doux petit">' + esc(i.plateau.valeur) + '</span>' : '') + '</figcaption></figure>').join('') + '</div>';
    if (!actif) h += '<div class="video-actions"><button type="button" class="btn" data-action="plateau-refaire">' + (vues.length ? 'Refaire ces vues' : 'Faire les vues') + '</button></div>';
    return h + '</div>';
  }
  function blocStudioPhoto(b) {
    const s = b.studio_photo || {}, L = b.liens || {}, plans = s.plans || [];
    const actif = s.etat === 'prise' || s.etat === 'controle';
    let h = '<div class="rx-bloc studio-photo"><h3 class="titre-bloc">En option : les mises en scène par IA</h3>' +
      '<p class="petit doux">Iris met le vrai produit en scène à partir de ses photos : l\'ouverture de la galerie, le produit posé dans les couleurs de la marque, en main, une image pour chaque bénéfice promis, trois moments du quotidien, un bandeau, des gros plans recadrés dans les vraies photos. Salomé compare chaque image aux vraies photos : un produit qui a changé, un texte ajouté ou une image moyenne ne part pas. La boutique dit à ses clients quelles photos sont des mises en scène créées par IA.</p>';
    if (actif) {
      const revenues = plans.filter((p) => ['a_controler', 'garde', 'ecarte', 'echec'].indexOf(p.etat) >= 0).length;
      h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Iris</strong> ' + (s.etat === 'prise' ? 'fait les photos : ' + revenues + ' sur ' + plans.length + ' revenues.' : 'a fini la prise de vue, Salomé contrôle les images.') + ' Dépensé jusqu\'ici : ' + dollars(s.depense) + '.</p></div>';
    } else if (s.etat === 'fait' && !s.gardees) {
      h += '<div class="bandeau jaune"><p><strong>Aucune image n\'a passé le contrôle</strong> : la boutique garde ses photos. Dépensé : ' + dollars(s.depense) + '.</p></div>';
    } else if (s.etat === 'fait') {
      h += '<div class="bandeau vert"><p><strong>' + s.gardees + ' image' + (s.gardees > 1 ? 's' : '') + ' du studio sur la boutique.</strong>' + (s.ecartees ? ' ' + s.ecartees + ' écartée' + (s.ecartees > 1 ? 's' : '') + ' au contrôle.' : '') + ' Dépensé : ' + dollars(s.depense) + '.</p></div>';
    } else if (s.etat === 'erreur') {
      h += '<div class="bandeau rouge"><p>' + esc(s.erreur || 'Le studio photo s\'est arrêté.') + ' La boutique garde ses photos.</p></div>';
    }
    if (s.direction) h += '<p class="petit"><strong>La direction photo :</strong> ' + esc(s.direction) + '</p>';
    if (plans.length) {
      h += '<div class="studio-plans">' + plans.map((p) => {
        const e = ETAT_PLAN[p.etat] || ETAT_PLAN.a_envoyer, img = p.image && L[p.image] ? '<img src="' + esc(L[p.image]) + '" alt="" loading="lazy">' : '<span class="studio-vide doux petit">' + esc(PLACE_STUDIO[p.place] || p.place_nom) + '</span>';
        const soucis = (p.ecarts || []).concat(p.defauts || []);
        return '<figure class="studio-plan ' + esc(p.etat) + '"><div class="studio-img">' + img + '</div><figcaption><span class="studio-ligne"><span class="pill ' + e[0] + '">' + e[1] + (p.note ? ' · ' + p.note + '/10' : '') + '</span><strong>' + esc(PLACE_STUDIO[p.place] || p.place_nom) + (p.benefice ? ' ' + p.benefice : '') + '</strong></span>' +
          (p.legende ? '<span class="doux petit">' + esc(p.legende) + '</span>' : '') + (p.etat !== 'garde' && soucis.length ? '<span class="petit rouge-texte">' + esc(soucis.slice(0, 2).join(' ; ')) + '</span>' : '') + '</figcaption></figure>';
      }).join('') + '</div>';
    }
    if (!actif) {
      const prix = prixStudio(s), refaire = s.etat === 'fait';
      h += '<div class="devis-videos"><div><p class="surtitre">' + (refaire ? 'Refaire les photos' : 'Faire les photos') + '</p><p class="petit doux">Environ ' + dollars(prix) + ' au plus, sur ton budget IA du jour : fal pour les images (0,15 $ l\'image, une ratée refaite une fois), Claude pour le plan et le contrôle.' + (refaire ? ' Les nouvelles images remplacent celles du studio, place par place.' : '') + '</p></div>' +
        (!s.fal ? '<p class="petit rouge-texte">Il faut la clé fal (studio, Réglages, Connexions).</p>' : '<div class="video-actions"><button type="button" class="btn" data-action="photos-studio">' + (refaire ? 'Refaire' : 'Faire') + ' les photos (environ ' + dollars(prix) + ')</button></div>') + '</div>';
    }
    h += '<details class="studio-reglages"><summary class="petit">Réglages du studio photo</summary><div class="studio-reglages-corps">' +
      '<label class="case petit"><input type="checkbox" data-photos-auto' + (s.auto ? ' checked' : '') + '> Faire les photos pendant la fabrication des prochaines boutiques, sans attendre mon clic</label>' +
      '<label class="champ"><span>Au plus, par boutique</span><div class="avec-unite"><input type="number" min="1" max="20" step="0.5" value="' + esc(s.plafond || 6) + '" data-photos-plafond><span>$</span></div><small>Au-dessus, Iris laisse tomber les images les moins utiles (photos nettoyées, moments, produit posé) avant de lancer.</small></label>' +
      '<label class="case petit"><input type="checkbox" data-films-auto' + (s.films_auto ? ' checked' : '') + '> Animer le bandeau et l\'ouverture des boutiques en ligne, sans attendre mon clic (environ 1,20 $ le film)</label>' +
      '<label class="case petit"><input type="checkbox" data-saisons-auto' + (s.saisons_auto ? ' checked' : '') + '> Faire le décor de chaque saison quelques jours avant (Noël, l\'hiver, la fête des mères...), sans attendre mon clic</label>' +
      '<label class="champ"><span>Au plus, par mois, pour les décors et les films automatiques</span><div class="avec-unite"><input type="number" min="5" max="200" step="1" value="' + esc(s.saisons_max || 25) + '" data-saisons-max><span>$</span></div><small>Tous comptes faits sur le mois. Au-dessus, rien ne part tout seul : tu peux toujours lancer à la main.</small></label>' +
      '<div class="video-actions"><button type="button" class="btn" data-action="photos-reglages">Enregistrer</button></div></div></details>';
    return h + '</div>';
  }
  // Les scènes qui vivent (films en contexte) et le décor du moment (Noël en décembre, l'hiver en janvier...)
  const ETAT_FILM = { demande: ['gris', 'Part chez fal'], envoye: ['gris', 'Chez fal'], controle: ['bleu', 'Au contrôle'], a_voir: ['jaune', 'À regarder'], pret: ['vert', 'Sur la boutique'], rejete: ['rouge', 'Écarté'], erreur: ['rouge', 'Raté'] };
  const FILMS_ACTIFS = ['demande', 'envoye', 'controle'];
  function blocFilmsDecors(b) {
    const f = b.films || {}, s = b.studio_photo || {}, L = b.liens || {}, d = s.decors || {};
    const imgs = {}; (b.images || []).forEach((i) => { imgs[i.sha] = i; });
    const films = f.films || [];
    if (s.etat !== 'fait' && !films.length) return '';
    let h = '<div class="rx-bloc studio-films"><h3 class="titre-bloc">Les scènes qui vivent</h3>' +
      '<p class="petit doux">Le bandeau et l\'ouverture deviennent des films de ' + (f.duree || 5) + ' secondes en boucle (' + esc(f.modele || 'Kling') + ', en 1080p) : la photo au début et à la fin, ce qui bouge c\'est le décor, jamais le produit. Salomé compare l\'image du milieu du film à la photo : si le produit a changé, le film est écarté et la photo reste. Sur la boutique, la photo s\'affiche d\'abord, le film s\'y fond quand il est à l\'écran, jamais lu chez un visiteur qui demande moins d\'animations.</p>';
    if (films.length) {
      h += '<div class="studio-plans">' + films.map((x) => {
        const e = ETAT_FILM[x.etat] || ETAT_FILM.demande, im = imgs[x.sha] || {};
        const media = x.video && L[x.video] && ['pret', 'a_voir'].indexOf(x.etat) >= 0
          ? '<video src="' + esc(L[x.video]) + '" muted loop playsinline controls preload="metadata"' + (im.chemin && L[im.chemin] ? ' poster="' + esc(L[im.chemin]) + '"' : '') + '></video>'
          : (im.chemin && L[im.chemin] ? '<img src="' + esc(L[im.chemin]) + '" alt="" loading="lazy">' : '<span class="studio-vide doux petit">' + esc(PLACE_STUDIO[x.place] || x.place || '') + '</span>');
        const actions = x.etat === 'a_voir' ? '<span class="video-actions"><button type="button" class="btn petit" data-action="film-garder" data-sha="' + esc(x.sha) + '">Il est bon, il part</button><button type="button" class="btn fantome petit" data-action="film-ecarter" data-sha="' + esc(x.sha) + '">L\'écarter</button></span>'
          : x.etat === 'pret' ? '<span class="video-actions"><button type="button" class="btn fantome petit" data-action="film-ecarter" data-sha="' + esc(x.sha) + '">Le retirer de la boutique</button></span>'
          : x.etat === 'erreur' || (x.etat === 'rejete' && (f.retentables || []).indexOf(x.sha) >= 0) ? '<span class="video-actions"><button type="button" class="btn fantome petit" data-action="films-demander" data-sha="' + esc(x.sha) + '">' + (x.etat === 'erreur' ? 'Relancer' : 'Retenter') + ' (environ ' + dollars(f.prix) + ')</button></span>' : '';
        return '<figure class="studio-plan film-plan ' + esc(x.etat) + '"><div class="studio-img">' + media + '</div><figcaption><span class="studio-ligne"><span class="pill ' + e[0] + '">' + e[1] + (x.note != null ? ' · ' + x.note + '/10' : '') + '</span><strong>' + esc(PLACE_STUDIO[x.place] || x.place || '') + (x.saison ? ' · ' + esc((d.noms || {})[x.saison] || x.saison) : '') + '</strong></span>' +
          (x.pourquoi || x.erreur ? '<span class="petit ' + (x.etat === 'pret' ? 'doux' : 'rouge-texte') + '">' + esc(x.pourquoi || x.erreur) + '</span>' : '') + actions + '</figcaption></figure>';
      }).join('') + '</div>';
    }
    const n = (f.a_filmer || []).length;
    if (n) {
      h += '<div class="devis-videos"><div><p class="surtitre">Animer ' + (n > 1 ? 'les ' + n + ' scènes' : 'la scène') + '</p><p class="petit doux">Environ ' + dollars(f.devis) + ' (' + dollars(f.prix) + ' le film, contrôle compris), sur ton budget IA du jour.</p></div>' +
        (!s.fal ? '<p class="petit rouge-texte">Il faut la clé fal (studio, Réglages, Connexions).</p>' : '<div class="video-actions"><button type="button" class="btn" data-action="films-demander">Animer (environ ' + dollars(f.devis) + ')</button></div>') + '</div>';
    }
    // le décor du moment
    if (s.etat === 'fait' || (d.faites || []).length) {
      const nom = (k) => (d.noms || {})[k] || k;
      const du = d.du_jour ? nom(d.du_jour) : null, pro = d.prochain;
      h += '<h3 class="titre-bloc">Le décor du moment</h3><p class="petit doux">La même prise de vue dans le décor de la saison : Noël en décembre, l\'hiver en janvier, la fête des mères, l\'été... L\'ouverture, le bandeau, deux moments et le produit posé changent de décor tout seuls le jour venu, puis reviennent à ceux de toujours. Iris dit d\'abord si le décor va au produit (une perceuse pour la Saint-Valentin, non).</p>' +
        '<p class="petit">' + (du ? 'Aujourd\'hui : <strong>' + esc(du) + '</strong>' + ((d.faites || []).indexOf(d.du_jour) >= 0 ? ', décor fait.' : ', pas encore de décor.') : 'Pas de décor de saison aujourd\'hui.') +
        (pro && pro.cle !== d.du_jour ? ' Prochain : <strong>' + esc(pro.nom) + '</strong> (' + (pro.des_maintenant ? 'dès maintenant' : 'sur la boutique à partir du ' + esc(dateCourte(pro.visible || pro.debut))) + ').' : '') + '</p>' +
        ((d.refus || []).length ? '<p class="petit doux">Décors écartés : ' + d.refus.map((x) => esc(x.nom) + (x.pourquoi ? ' (' + esc(x.pourquoi) + ')' : '')).join(' ; ') + '</p>' : '');
      const cible = pro && (d.faites || []).indexOf(pro.cle) < 0 ? pro : (d.du_jour && (d.faites || []).indexOf(d.du_jour) < 0 ? { cle: d.du_jour, nom: nom(d.du_jour) } : null);
      if (cible && s.etat !== 'prise' && s.etat !== 'controle') h += '<div class="devis-videos"><div><p class="surtitre">Faire le décor « ' + esc(cible.nom) + ' »</p><p class="petit doux">Environ ' + dollars(s.devis_saison) + ' au plus (cinq scènes, contrôlées comme les autres), sur ton budget IA du jour.' + (s.films_auto ? ' Le bandeau et l\'ouverture deviendront des films ensuite.' : '') + '</p></div>' +
        (!s.fal ? '' : '<div class="video-actions"><button type="button" class="btn" data-action="decor-lancer" data-saison="' + esc(cible.cle) + '">Faire le décor (environ ' + dollars(s.devis_saison) + ')</button></div>') + '</div>';
    }
    return h + '</div>';
  }
  const dateCourte = (iso) => { try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); } catch (e) { return iso; } };
  // les photos gardées que Nils n'a jamais regardées : elles peuvent porter du texte ou la marque d'un autre vendeur
  function blocPhotosNonVues(b) {
    const x = b.photos_non_vues;
    if (!x || !x.n) return '';
    return '<div class="photos-a-relire"><p><strong>' + (x.n > 1 ? x.n + ' photos gardées n\'ont' : '1 photo gardée n\'a') + ' jamais été regardée' + (x.n > 1 ? 's' : '') + '</strong> : ' + (x.n > 1 ? 'elles peuvent' : 'elle peut') + ' porter du texte en anglais ou la marque d\'un autre vendeur. Tant que Nils ne les a pas vues, la page ne s\'en sert pas pour illustrer ses rubriques.</p>' +
      '<div class="video-actions"><button type="button" class="btn" data-action="photos-relire">Les faire regarder par Nils (environ ' + dollars(x.devis) + ')</button></div></div>';
  }
  // les photos du fournisseur qui n'ont pas pu être importées à la lecture de la fiche : on les reprend en un clic
  function blocPhotosRatees(b) {
    const x = b.photos_reprise, n = x ? x.n : 0;
    if (!n) return '';
    return '<div class="photos-a-relire"><p><strong>' + (n > 1 ? n + ' photos du fournisseur n\'ont' : '1 photo du fournisseur n\'a') + ' pas pu être importée' + (n > 1 ? 's' : '') + '</strong> à la lecture de la fiche (le fournisseur a été lent). La tour les reprend, puis Nils les regarde : une photo couverte de texte ne va pas sur la page.</p>' +
      '<div class="video-actions"><button type="button" class="btn" data-action="photos-reprendre">Reprendre les photos du fournisseur</button></div></div>';
  }
  function panneauPhotos(b) {
    const imgs = (b.images || []).slice();
    return blocPlateau(b) + blocStudioPhoto(b) + blocFilmsDecors(b) + blocPhotosRatees(b) + blocPhotosNonVues(b) + '<div class="formulaire"><div class="photos-tete"><p class="petit doux">La première photo gardée ouvre la galerie. Une photo avec du texte incrusté (souvent celles des fournisseurs) vend moins bien.</p><label class="btn"><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-ajout-photos>Ajouter des photos</label></div>' +
      (imgs.length ? '<ol class="photos" data-form="photos">' + imgs.map((i, k) => '<li class="photo' + (i.garde ? '' : ' ecartee') + '" data-sha="' + esc(i.sha) + '"><span class="photo-img"><img src="' + esc((b.liens || {})[i.chemin] || '') + '" alt="" loading="lazy">' + (i.texte ? '<span class="pill jaune">Texte incrusté</span>' : i.vu === false ? '<span class="pill gris" title="Nils ne l\'a pas encore regardée">Pas regardée</span>' : i.studio ? '<span class="pill bleu" title="' + esc('Studio photo' + (i.studio.legende ? ' : ' + i.studio.legende : '')) + '">' + esc(PLACE_STUDIO[i.studio.place] || 'Studio') + '</span>' : i.genere && !i.rendu3d ? '<span class="pill gris">IA</span>' : '') + (i.rendu3d ? '<span class="pill bleu">Packshot 3D</span>' : i.genere ? '<span class="pill jaune">Mise en scène IA</span>' : '') + (i.garde && i.sur_site === false && !i.genere && !i.rendu3d && !i.texte ? '<span class="pill gris" title="Le studio a fait mieux : cette photo du fournisseur reste dans le dossier mais n\'est plus montrée sur la boutique">Pas sur le site</span>' : '') + '</span>' +
        '<span class="photo-reglages"><select data-role aria-label="Rôle">' + Object.keys(ROLES).map((r) => '<option value="' + r + '"' + (i.role === r ? ' selected' : '') + '>' + ROLES[r] + '</option>').join('') + '</select>' +
        '<label class="case petit"><input type="checkbox" data-garde' + (i.garde ? ' checked' : '') + '> Gardée</label>' +
        '<span class="photo-ordre"><button type="button" class="mini" data-action="photo-haut" aria-label="Monter"' + (k === 0 ? ' disabled' : '') + '>↑</button><button type="button" class="mini" data-action="photo-bas" aria-label="Descendre"' + (k === imgs.length - 1 ? ' disabled' : '') + '>↓</button></span>' +
        (i.largeur ? '<span class="petit doux mono">' + i.largeur + ' × ' + i.hauteur + '</span>' : '') + '</span></li>').join('') + '</ol>' : '<div class="vide"><p>Pas encore de photo.</p></div>') + '</div>';
  }
  async function enregistrerPhotos() {
    const out = $$('.photo', $('#panneau')).map((li, k) => ({ sha: li.dataset.sha, ordre: k, garde: $('[data-garde]', li).checked, role: $('[data-role]', li).value }));
    return sauver({ images: out }, 'Photos enregistrées');
  }

  // Vente : pays, retours, préparation, contact, médiateur
  // Rose, le client mystère : ce qu'elle a vu à sa dernière visite de la boutique en ligne
  const VISITE_ETAT = { ok: ['vert', 'Tout va bien'], attention: ['jaune', 'À regarder'], panne: ['rouge', 'Une panne'] };
  const VISITE_POINT = { ok: 'Bon', attention: 'À regarder', panne: 'Panne', info: 'Pour info' };
  function blocVisite(b) {
    if (b.statut !== 'en_ligne') return '';
    const v = b.visite || {}, pts = v.points || [], soucis = pts.filter((p) => p.etat === 'panne' || p.etat === 'attention');
    const tete = !v.le ? '<span class="pill gris">Première visite à venir</span>' : '<span class="pill ' + (VISITE_ETAT[v.etat] || VISITE_ETAT.ok)[0] + '">' + esc(v.etat === 'attention' ? (soucis.length > 1 ? soucis.length + ' points à regarder' : 'Un point à regarder') : (VISITE_ETAT[v.etat] || VISITE_ETAT.ok)[1]) + '</span>';
    const jours = v.jours || [], nPanne = jours.filter((x) => x.etat === 'panne').length, nAtt = jours.filter((x) => x.etat === 'attention').length, nOk = jours.length - nPanne - nAtt;
    return '<div class="rx-bloc sante"><h3 class="titre-bloc">Le client mystère</h3>' +
      '<p class="sante-tete">' + tete + (v.le ? ' <span class="doux petit">Dernière visite : ' + esc(quand(v.le)) + (v.par === 'louis' ? ' (à ta demande)' : '') + (v.depuis && v.etat !== 'ok' ? ' · depuis ' + esc(quand(v.depuis)) : '') + '</span>' : '') + '</p>' +
      (pts.length ? '<ul class="sante-points">' + pts.map((p) => '<li class="' + esc(p.etat) + '"><span class="sante-etat">' + esc(VISITE_POINT[p.etat] || p.etat) + '</span><span class="sante-texte"><strong>' + esc(p.nom) + '</strong>' + (p.detail ? '<span class="doux petit">' + esc(p.detail) + '</span>' : '') + '</span></li>').join('') + '</ul>' : '') +
      (jours.length > 1 ? '<div class="sante-jours"><span class="sante-bande" aria-hidden="true">' + jours.map((x) => '<i class="' + esc(x.etat) + '" title="' + esc(new Date(x.j + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ' : ' + (VISITE_POINT[x.etat] || 'Bon')) + '"></i>').join('') + '</span><span class="doux petit">Sur ' + jours.length + ' jours : ' + nOk + ' sans souci' + (nAtt ? ', ' + nAtt + ' avec un point à regarder' : '') + (nPanne ? ', ' + nPanne + ' avec une panne' : '') + '.</span></div>' : '') +
      '<div class="video-actions"><button type="button" class="btn" data-action="visite-lancer">Visiter maintenant</button></div>' +
      '<p class="petit doux">Chaque jour, et après chaque mise en ligne, Rose visite la boutique comme un client : la page, le prix, la photo, les pages obligatoires, la caisse, Stripe, la fiche Google. Elle n\'achète rien et n\'écrit rien. Une page en retard sur le Comptoir se republie toute seule ; une panne t\'arrive par email.</p></div>';
  }
  function panneauVente(b) {
    const r = b.reglages;
    return blocVisite(b) + '<form data-form="vente" class="formulaire">' +
      '<h3 class="titre-bloc">Pays livrés</h3><div class="pays">' + Object.keys(S.d.pays).map((p) => '<label class="case"><input type="checkbox" name="pays" value="' + p + '"' + (r.pays.indexOf(p) >= 0 ? ' checked' : '') + '> ' + esc(S.d.pays[p]) + '</label>').join('') + '</div>' +
      '<p class="petit doux">Outre-mer : l\'octroi de mer et des délais plus longs s\'appliquent ; ne coche qu\'en connaissance de cause.</p>' +
      '<div class="grille-2"><label class="champ"><span>Retours acceptés pendant</span><div class="avec-unite"><input name="retours_jours" type="number" min="14" max="100" value="' + esc(r.retours_jours) + '"><span>jours</span></div><small>14 jours au minimum (droit de rétractation).</small></label>' +
      '<label class="champ"><span>Préparation avant expédition</span><div class="avec-unite"><input name="preparation_jours" type="number" min="0" max="10" value="' + esc(r.preparation_jours) + '"><span>jours ouvrés</span></div></label></div>' +
      '<label class="champ"><span>Email de contact affiché</span><input name="email" type="email" value="' + esc(r.email || '') + '" placeholder="' + esc((S.d.vendeur || {}).email || 'contact@…') + '"><small>Sinon, celui du vendeur (Réglages).</small></label>' +
      '<h3 class="titre-bloc">Médiateur de la consommation</h3><p class="petit doux">Obligatoire pour vendre aux particuliers. Adhésion annuelle auprès d\'un médiateur agréé (ex. CM2C, Medicys), puis son nom et son site ici : ils s\'affichent dans les CGV.</p>' +
      '<div class="grille-2"><label class="champ"><span>Nom du médiateur</span><input name="mediateur_nom" maxlength="120" value="' + esc((r.mediateur || {}).nom || '') + '"></label><label class="champ"><span>Son site</span><input name="mediateur_url" type="url" value="' + esc((r.mediateur || {}).url || '') + '" placeholder="https://…"></label></div>' + blocSecurite(b) + '</form>';
  }
  // La sécurité du produit (règlement (UE) 2023/988) : ce que le fournisseur donne, affiché sur la fiche du produit
  function messageFournisseur(b) {
    const ap = b.appro || {}, nom = (b.produit || {}).nom_generique || (b.contenu || {}).titre_produit || b.nom, pid = ap.pid || ap.pressentie;
    return 'Hello,\n\nI sell this product to consumers in the European Union: ' + nom + (pid ? ' (CJ product ID: ' + pid + ')' : '') + '.\n\nUnder Regulation (EU) 2023/988 on general product safety (Article 19), my online offer must show:\n1. the manufacturer\'s name (or registered trade name or trade mark), postal address and e-mail address;\n2. if the manufacturer is not established in the EU: the name, postal address and e-mail address of the responsible person established in the EU (authorised representative, importer or fulfilment service provider);\n3. the product type, model or batch reference;\n4. any warnings and safety information that come with the product.\n\nCould you send me this information? Thank you.';
  }
  function blocSecurite(b) {
    const s = (b.reglages || {}).securite || { fabricant: {}, responsable: {}, hors_ue: true }, manque = b.securite_manque || [];
    const champ = (n, label, val, attrs) => '<label class="champ"><span>' + label + '</span><input name="' + n + '" value="' + esc(val || '') + '"' + (attrs || '') + '></label>';
    return '<h3 class="titre-bloc">Sécurité du produit <span class="pill ' + (manque.length ? 'rouge">À compléter' : 'vert">Complète') + '</span></h3>' +
      '<p class="petit doux">Obligatoire pour vendre dans l\'Union européenne (règlement 2023/988) : la fiche du produit doit donner le fabricant et, s\'il est établi hors de l\'Union, une personne responsable dans l\'Union. Ces informations viennent du fournisseur : rien ne s\'invente ici. Elles s\'affichent sur la fiche, dans « Sécurité du produit ».</p>' +
      (manque.length ? '<p class="petit"><strong>Il manque ' + esc(manque.join(', ')) + '.</strong></p>' : '') +
      '<div class="grille-2">' + champ('sec_fab_nom', 'Fabricant (nom ou marque)', s.fabricant.nom, ' maxlength="120"') + champ('sec_fab_email', 'Son adresse électronique', s.fabricant.email, ' type="email"') + '</div>' +
      champ('sec_fab_adresse', 'Son adresse postale', s.fabricant.adresse, ' maxlength="240"') +
      '<label class="case"><input type="checkbox" name="sec_hors_ue"' + (s.hors_ue !== false ? ' checked' : '') + '> Le fabricant est établi hors de l\'Union européenne</label>' +
      '<div data-sec-resp' + (s.hors_ue !== false ? '' : ' hidden') + '><div class="grille-2">' + champ('sec_resp_nom', 'Personne responsable dans l\'UE', s.responsable.nom, ' maxlength="120"') + champ('sec_resp_email', 'Son adresse électronique', s.responsable.email, ' type="email"') + '</div>' +
      champ('sec_resp_adresse', 'Son adresse postale (dans l\'Union)', s.responsable.adresse, ' maxlength="240"') + '</div>' +
      champ('sec_reference', 'Référence du produit (modèle, lot)', s.reference, ' maxlength="80"') +
      '<label class="champ"><span>Avertissements et consignes de sécurité</span><textarea name="sec_avertissements" rows="3" maxlength="1500" placeholder="Ceux qui figurent sur le produit, son emballage ou sa notice, en français.">' + esc(s.avertissements || '') + '</textarea></label>' +
      '<details class="groupe"><summary>Demander ces informations au fournisseur</summary><p class="petit doux">Un message prêt à envoyer (en anglais) : colle-le dans la discussion avec ton fournisseur.</p><pre class="modale-extrait" data-msg-fournisseur>' + esc(messageFournisseur(b)) + '</pre><div class="video-actions"><button type="button" class="btn" data-action="copier-fournisseur">Copier le message</button></div></details>';
  }
  async function enregistrerVente() {
    const f = $('[data-form="vente"]');
    const pays = $$('input[name="pays"]:checked', f).map((x) => x.value);
    if (!pays.length) { toast('Coche au moins un pays.', 'ko'); return; }
    const securite = f.sec_fab_nom ? { fabricant: { nom: f.sec_fab_nom.value.trim(), adresse: f.sec_fab_adresse.value.trim(), email: f.sec_fab_email.value.trim() }, hors_ue: f.sec_hors_ue.checked, responsable: { nom: f.sec_resp_nom.value.trim(), adresse: f.sec_resp_adresse.value.trim(), email: f.sec_resp_email.value.trim() }, reference: f.sec_reference.value.trim(), avertissements: f.sec_avertissements.value.trim() } : undefined;
    return sauver({ reglages: { pays, retours_jours: Number(f.retours_jours.value), preparation_jours: Number(f.preparation_jours.value), email: f.email.value.trim(), mediateur: { nom: f.mediateur_nom.value.trim(), url: f.mediateur_url.value.trim() }, securite } }, 'Réglages enregistrés');
  }

  async function sauver(patch, message) {
    const b = S.b, bouton = $('.barre-enregistrer .btn.noir');
    if (bouton) { bouton.disabled = true; bouton.textContent = 'Enregistrement…'; }
    try {
      const r = await agir('modifier', Object.assign({ id: b.id }, patch));
      S.sale = false;
      S.b = null; appliquer(r.boutique, true);
      toast(message + (r.publication ? ' · ' + r.publication : ''), 'ok');
      demarrerSuivi();
    } catch (e) { toast(e.message, 'ko'); if (bouton) { bouton.disabled = false; bouton.textContent = 'Enregistrer'; } }
  }
  function marquerSale() {
    if (S.sale) return;
    S.sale = true;
    const z = $('#panneau');
    const action = { textes: 'sauver-textes', produit: 'sauver-produit', design: 'sauver-design', photos: 'sauver-photos', reglages: 'sauver-vente' }[S.onglet];
    if (z && action && !$('.barre-enregistrer', z)) z.insertAdjacentHTML('beforeend', barreEnregistrer(action));
  }

  /* ── les commandes ── */
  // les services permanents ne se « terminent » pas : ils disent où ils en sont
  const ETAT_SERVICE = {
    reseaux: { attente: 'Prêt', en_cours: 'Publie', fait: 'Actif', erreur: 'Une publication arrêtée' },
    sav: { attente: 'Prête', en_cours: 'Des clients attendent', fait: 'À jour', erreur: 'À voir' },
    approvisionnement: { attente: 'Prêt', en_cours: 'Des commandes attendent', fait: 'À jour', erreur: 'À voir' },
    visite: { attente: 'Première visite à venir', en_cours: 'Des points à regarder', fait: 'Tout va bien', erreur: 'Une panne' },
  };
  const STATUT_CMD_CLASSE = { payee: 'bleu', preparation: 'jaune', expediee: 'vert', livree: 'vert-plein', remboursee: 'gris', annulee: 'gris' };
  function tableCommandes(liste, dansBoutique) {
    if (!liste.length) return '<div class="vide"><p>Pas encore de commande.' + (dansBoutique ? ' Elles arrivent ici dès que les ventes sont ouvertes.' : '') + '</p></div>';
    return '<div class="table-defile"><table class="table"><thead><tr><th>N°</th><th>Date</th>' + (dansBoutique ? '' : '<th>Boutique</th>') + '<th>Client</th><th class="droite">Montant</th><th>Statut</th></tr></thead><tbody>' +
      liste.map((c) => '<tr data-commande="' + c.id + '" tabindex="0"><td class="mono">' + esc(c.numero) + (c.test ? ' <span class="pill contour">test</span>' : '') + '</td><td>' + esc(quand(c.created_at)) + '</td>' + (dansBoutique ? '' : '<td>' + esc(c.boutique) + '</td>') + '<td>' + esc((c.client || {}).nom || '') + '<br><span class="doux petit">' + esc(((c.client || {}).adresse || {}).ville || '') + '</span></td><td class="droite mono">' + eur(c.montant) + '</td><td><span class="pill ' + (STATUT_CMD_CLASSE[c.statut] || '') + '">' + esc(S.d.statuts_commande[c.statut] || c.statut) + '</span>' + pillAppro(c) + (c.promis && c.promis.retard ? ' <span class="pill rouge">En retard</span>' : '') + (c.paiement && c.paiement.litige && c.paiement.litige.a_repondre ? ' <span class="pill rouge">Litige à traiter</span>' : c.paiement && c.paiement.litige && !c.paiement.litige.clos ? ' <span class="pill jaune">Litige en cours</span>' : c.paiement && c.paiement.risque && !c.paiement.litige ? ' <span class="pill jaune">Paiement à vérifier</span>' : '') + (c.remboursement && c.remboursement.en_cours ? ' <span class="pill rouge">Remboursement à vérifier</span>' : c.remboursement && c.remboursement.attente > 0 ? ' <span class="pill jaune">Remboursement en attente</span>' : c.remboursement && c.remboursement.rendu > 0 && c.statut !== 'remboursee' ? ' <span class="pill contour">' + esc(eurC(c.remboursement.rendu)) + ' rendus</span>' : '') + (c.retractation ? ' <span class="pill ' + (c.retractation.statut === 'recue' ? 'rouge' : 'gris') + '">Rétractation</span>' : '') + '</td></tr>').join('') + '</tbody></table></div>';
  }
  async function chargerCommandes() {
    try {
      const r = await lire('commandes'); S.commandes = r.commandes; S.retractations = r.retractations || []; S.fournisseurs = r.fournisseurs || {}; S.cj = !!r.cj; const z = $('#commandes'); if (z) z.innerHTML = tableCommandes(r.commandes, false);
      const zr = $('#retractations'); if (zr) { const h = blocRetractations(S.retractations, false); zr.innerHTML = h; zr.hidden = !h; }
      if (S.tiroirCmd && $('#tiroir') && !$('#tiroir').hidden) ouvrirCommande(S.tiroirCmd);
      if (S.cmdOuvrir) { ouvrirCommande(S.cmdOuvrir); S.cmdOuvrir = null; }
    }
    catch (e) { const z = $('#commandes'); if (z) z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }
  function ouvrirCommande(id) {
    const c = (S.commandes || []).find((x) => x.id === id);
    const t = $('#tiroir');
    if (!c || !t) return;
    const a = (c.client || {}).adresse || {}, sv = c.suivi || {};
    const ret = c.retractation ? (S.retractations || []).find((x) => x.id === c.retractation.id) : null;
    S.tiroirCmd = id;
    t.hidden = false;
    if (c.reclamation && c.reclamation.non_lus && !(S.recLu || {})[id]) { S.recLu = Object.assign({}, S.recLu, { [id]: true }); agir('reclamation_lu', { commande: id }).catch(() => null); }
    t.innerHTML = '<div class="tiroir-tete"><div><p class="surtitre">' + esc(c.boutique) + '</p><h2 class="mono">' + esc(c.numero) + '</h2></div><button class="btn fantome icone" data-action="fermer-tiroir" aria-label="Fermer">×</button></div>' +
      '<div class="tiroir-corps">' + (ret ? '<ul class="retractations">' + carteRetractation(ret, true) + '</ul>' : '') + '<div class="fiche"><div class="fiche-ligne"><span class="doux">Payée le</span><span>' + esc(quand(c.created_at)) + (c.test ? ' (test)' : '') + '</span></div><div class="fiche-ligne"><span class="doux">Montant</span><strong class="mono">' + eur(c.montant) + '</strong></div><div class="fiche-ligne"><span class="doux">dont livraison</span><span class="mono">' + eur(c.livraison) + '</span></div>' +
      ((c.pieces || []).length ? c.pieces.map((p) => '<div class="fiche-ligne"><span class="doux">' + (p.type === 'avoir' ? 'Avoir' : 'Facture') + '</span><span><a class="lien mono" href="' + esc(p.lien) + '" download>' + esc(p.numero) + '</a> <span class="doux petit">' + esc(p.type === 'avoir' ? eur(p.montant) + ' · émis le ' : 'émise le ') + esc(quand(p.emise_le)) + '</span></span></div>').join('') : c.test ? '' : '<div class="fiche-ligne"><span class="doux">Facture</span><span class="doux petit">pas encore émise</span></div>') +
      (c.promis ? '<div class="fiche-ligne"><span class="doux">Promise au plus tard le</span><span>' + esc(new Date(c.promis.le).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })) + (c.promis.retard ? ' <span class="pill rouge">En retard</span>' : '') + '</span></div>' : '') + '</div>' +
      (c.promis && c.promis.retard ? '<div class="retard-bloc">' + (c.retard_prevenu ? '<p class="petit doux">Le client a été prévenu du retard' + (c.retard_prevenu_le ? ' le ' + esc(quand(c.retard_prevenu_le)) : '') + '. S\'il te fixe un nouveau délai pour être livré et que le colis n\'arrive pas, il peut annuler la vente : le remboursement est alors dû sous 14 jours.</p>' : '<p class="petit">La date promise est dépassée. Préviens le client avant qu\'il n\'écrive.</p><button type="button" class="btn petit noir" data-action="retard-prevenir" data-id="' + c.id + '">Prévenir le client</button>') + '</div>' : '') +
      '<h3 class="titre-bloc">Articles</h3><ul class="articles">' + (c.lignes || []).map((l) => '<li><span>' + esc(l.produit) + (l.detail ? '<br><span class="doux petit">' + esc(l.detail) + '</span>' : '') + '</span><span class="mono">× ' + l.quantite + '</span><span class="mono">' + eur(l.total) + '</span></li>').join('') + '</ul>' +
      '<h3 class="titre-bloc">Livrer à</h3><p class="adresse">' + esc((c.client || {}).nom || '') + '<br>' + esc(a.ligne1 || '') + (a.ligne2 ? '<br>' + esc(a.ligne2) : '') + '<br>' + esc((a.cp || '') + ' ' + (a.ville || '')) + '<br>' + esc(a.pays || '') + '</p><p class="petit"><a href="mailto:' + esc((c.client || {}).email || '') + '">' + esc((c.client || {}).email || '') + '</a>' + ((c.client || {}).telephone ? ' · ' + esc(c.client.telephone) : '') + '</p>' +
      blocPaiement(c) + blocAppro(c) + blocReclamation(c) + blocRemboursement(c) +
      '<form data-form="commande" data-id="' + c.id + '" class="formulaire"><label class="champ"><span>Statut</span><select name="statut">' + Object.keys(S.d.statuts_commande).map((k) => '<option value="' + k + '"' + (c.statut === k ? ' selected' : '') + '>' + esc(S.d.statuts_commande[k]) + '</option>').join('') + '</select></label>' +
      '<div class="grille-2"><label class="champ"><span>Numéro de suivi</span><input name="numero" value="' + esc(sv.numero || '') + '"></label><label class="champ"><span>Transporteur</span><input name="transporteur" value="' + esc(sv.transporteur || '') + '" placeholder="La Poste, Colissimo, Cainiao…"></label></div>' +
      '<label class="champ"><span>Lien de suivi</span><input name="url" type="url" value="' + esc(sv.url || '') + '" placeholder="https://…"></label>' +
      '<label class="case"><input type="checkbox" name="prevenir" checked> Prévenir le client par email quand je passe en « Expédiée »</label>' +
      '<button class="btn noir grand" type="submit">Enregistrer</button></form>' +
      ((c.journal || []).length ? '<h3 class="titre-bloc">Journal</h3><ul class="journal">' + c.journal.slice(0, 12).map((j) => '<li><span class="doux petit">' + esc(quand(j.le)) + '</span> ' + esc(j.quoi) + '</li>').join('') + '</ul>' : '') + '</div>';
  }
  // Prévenir un ou plusieurs clients que leur commande a dépassé la date promise : Louis lit l'email exact, puis confirme
  async function prevenirRetardUi(ids, bouton, apres) {
    const n = ids.length, libelle = bouton.textContent;
    bouton.disabled = true;
    try {
      const ap = (await agir('retard_prevenir', { commandes: ids, apercu: true })).apercu;
      const oui = await confirmer(n > 1 ? 'Prévenir ' + n + ' clients du retard ?' : 'Prévenir ce client du retard ?', (n > 1 ? 'Un email part à chacun' : 'Un email lui part') + ', au nom de la boutique : la date promise, où en est le colis, et la possibilité de te demander l\'annulation et le remboursement. Un seul email par commande.' + (n > 1 ? ' Voici celui de la première :' : ''), n > 1 ? 'Envoyer les ' + n + ' emails' : 'Envoyer l\'email', false, 'À : ' + (ap.a || '') + '\nObjet : ' + ap.sujet + '\n\n' + ap.texte);
      if (!oui) { bouton.disabled = false; return; }
      bouton.textContent = 'Envoi…';
      const r = await agir('retard_prevenir', { commandes: ids });
      toast(r.prevenus ? (r.prevenus > 1 ? r.prevenus + ' clients prévenus' : 'Client prévenu') : 'Aucun email à envoyer : déjà prévenu', 'ok');
      await apres();
    } catch (x) { toast(x.message, 'ko'); bouton.disabled = false; bouton.textContent = libelle; }
  }
  async function enregistrerCommande(f) {
    const id = Number(f.dataset.id);
    try {
      const r = await agir('commande', { commande: id, statut: f.statut.value, suivi: { numero: f.numero.value.trim(), transporteur: f.transporteur.value.trim(), url: f.url.value.trim() }, prevenir: f.prevenir.checked });
      toast('Commande enregistrée' + (r.email ? ' · email ' + r.email : ''), 'ok');
      const i = (S.commandes || []).findIndex((x) => x.id === id);
      if (i >= 0) S.commandes[i] = Object.assign({}, S.commandes[i], r.commande);
      const z = $('#commandes'); if (z) z.innerHTML = tableCommandes(S.commandes, false);
      ouvrirCommande(id);
      // remboursée : sa rétractation passe en traitée côté tour, on recharge le bloc
      if (r.commande && r.commande.statut === 'remboursee' && (S.retractations || []).some((x) => x.commande_id === id && x.statut === 'recue')) await chargerCommandes();
      charger().then(majCoquille).catch(() => null);
    } catch (e) { toast(e.message, 'ko'); }
  }

  /* ── Sami, l'approvisionnement : la commande chez le fournisseur ── */
  const usd2 = (n) => Number(n || 0).toFixed(2).replace('.', ',') + ' $';
  const AP_CLASSE = { pret: 'contour', bloque: 'rouge', creation: 'jaune', a_payer: 'jaune', paiement: 'jaune', payee: 'vert', expediee: 'vert', livree: 'vert-plein', annulee: 'gris', annulee_fournisseur: 'rouge', commandee: 'vert', erreur: 'rouge' };
  const paysFr = (code) => { try { return new Intl.DisplayNames(['fr'], { type: 'region', fallback: 'none' }).of(String(code || '').toUpperCase()) || code; } catch (e) { return code; } };
  const ouverteCmd = (c) => ['payee', 'preparation'].indexOf(c.statut) >= 0;
  // la pastille de la liste : seulement ce qui demande un geste, ou ce qui est en route
  // (une réclamation ouverte chez CJ se voit dans la liste, et plus encore quand le support a répondu)
  function pillAppro(c) {
    const r = c.reclamation;
    const rec = r && r.etat === 'ouverte' ? ' <span class="pill ' + (r.non_lus ? 'rouge' : 'jaune') + '" title="Réclamation chez le fournisseur">' + (r.non_lus ? 'CJ a répondu' : 'Réclamation en cours') + '</span>' : '';
    return rec + pillAppro0(c);
  }
  function pillAppro0(c) {
    const ap = c.appro;
    if (!ap) return ouverteCmd(c) && c.statut === 'payee' ? ' <span class="pill contour" title="Pas encore passée au fournisseur">Fournisseur : à commander</span>' : '';
    if (['livree', 'expediee'].indexOf(ap.etat) >= 0 || !ouverteCmd(c) && ap.etat !== 'annulee_fournisseur') return '';
    const texte = ap.etat === 'a_payer' && ap.cj ? 'À payer ' + usd2(ap.cj.montant_usd) : ap.etat === 'pret' ? 'À commander' : ap.etat === 'payee' || ap.etat === 'commandee' ? 'Commandée' : ap.etat_nom;
    return ' <span class="pill ' + (AP_CLASSE[ap.etat] || 'gris') + '" title="Chez le fournisseur">' + esc(texte) + '</span>';
  }
  function blocAppro(c) {
    const ap = c.appro, f = (S.fournisseurs || {})[c.boutique_id] || {};
    const titre = (pill) => '<h3 class="titre-bloc">Fournisseur' + (pill || '') + '</h3>';
    const ligne = (a, b2) => '<div class="fiche-ligne"><span class="doux">' + a + '</span><span>' + b2 + '</span></div>';
    const bouton = (op, texte, classe, extra) => '<button type="button" class="btn ' + (classe || '') + '" data-action="appro" data-op="' + op + '" data-id="' + c.id + '"' + (extra || '') + '>' + texte + '</button>';
    const manuel = '<form data-form="appro-manuel" data-id="' + c.id + '" class="formulaire ap-manuel"><div class="grille-2"><label class="champ"><span>Coût payé au fournisseur <span class="doux">en euros, port compris</span></span><input name="cout_eur" inputmode="decimal" placeholder="9,50"></label><label class="champ"><span>Sa référence <span class="doux">facultatif</span></span><input name="reference" maxlength="80"></label></div><button class="btn" type="submit">Noter comme commandée</button></form>';
    if (!ap) {
      if (!ouverteCmd(c)) return '';
      if (S.cj && f.lie) return titre() + '<p class="petit doux">Sami prépare le devis de cette commande à son prochain passage (toutes les cinq minutes).</p><div class="ap-actions">' + bouton('appro_preparer', 'Préparer maintenant') + '</div>';
      return titre(' <span class="pill contour">À commander</span>') + '<p class="petit">' + (f.manuel && f.manuel.url ? 'À commander chez <a href="' + esc(f.manuel.url) + '" target="_blank" rel="noopener noreferrer">' + esc(f.manuel.nom || 'le fournisseur') + '</a>, avec l\'adresse du client ci-dessus.' : 'À commander chez ton fournisseur, avec l\'adresse du client ci-dessus.') +
        (S.cj ? ' Pour que Sami le fasse, relie le produit à sa fiche CJ dans l\'onglet Fournisseur de la boutique.' : '') + '</p>' + manuel;
    }
    const cj = ap.cj || {}, lignes = (ap.lignes || []).map((l) => l.quantite + ' × ' + esc(l.nom)).join(', ');
    const pill = ' <span class="pill ' + (AP_CLASSE[ap.etat] || 'gris') + '">' + esc(ap.etat_nom) + '</span>' + (ap.bac_a_sable ? ' <span class="pill contour" title="Commande payée en mode test : rien n\'est débité, rien ne part">bac à sable</span>' : '');
    const transport = ap.logistique ? esc(ap.logistique) + ' · départ ' + esc(paysFr(ap.depuis)) + (ap.delai ? ' (' + esc(ap.delai) + ' jours)' : '') : '';
    const erreur = ap.erreur ? '<p class="petit rouge-texte">' + esc(ap.erreur) + '</p>' : '';
    let h = titre(pill);
    if (ap.fournisseur === 'manuel') return h + '<div class="fiche">' + (ap.cout ? ligne('Coût payé', '<strong class="mono">' + eur(ap.cout.eur) + '</strong>') : '') + (ap.reference ? ligne('Référence', esc(ap.reference)) : '') + '</div>';
    if (ap.etat === 'bloque') return h + '<p class="petit rouge-texte">' + esc(ap.raison || ap.erreur || 'Cette commande ne peut pas partir chez le fournisseur.') + '</p><div class="ap-actions">' + (cj.orderId ? bouton('appro_annuler', 'Abandonner chez CJ') : bouton('appro_preparer', 'Refaire le devis')) + '</div>' + (cj.orderId ? '' : manuel);
    if (ap.etat === 'pret' || ap.etat === 'annulee') {
      const d = ap.devis;
      h += d ? '<div class="fiche">' + ligne('Chez CJ', lignes) + ligne('Transport', transport) + ligne('Devis', '<strong class="mono">' + usd2(d.total_usd) + '</strong> <span class="doux">environ ' + eur(d.total_eur) + '</span>') + '</div>' : '<p class="petit doux">' + (ap.etat === 'annulee' ? 'Commande fournisseur abandonnée.' : '') + '</p>';
      if (d && d.hors_tva_import) h += '<p class="petit doux">Hors TVA d\'import : CJ l\'ajoute au moment de créer la commande, tu verras le montant exact avant de payer.</p>';
      if (ap.lent) h += '<p class="petit rouge-texte">Ce transport est plus lent que la livraison promise sur ta boutique.</p>';
      if (ap.depuis_change) h += '<p class="petit doux">Cette variante n\'est pas en stock dans l\'entrepôt de la boutique : elle part de Chine.</p>';
      const autres = (ap.transports || []).filter((t) => t.nom !== ap.logistique);
      if (autres.length) h += '<p class="petit doux">Autres transports : ' + autres.map((t) => esc(t.nom) + ' ' + usd2(t.prix_usd) + (t.delai ? ' (' + esc(t.delai) + ' j)' : '') + ' <button type="button" class="lien" data-action="appro-transport" data-id="' + c.id + '" data-nom="' + esc(t.nom) + '">prendre</button>').join(' · ') + '</p>';
      return h + erreur + '<div class="ap-actions">' + bouton('appro_commander', 'Commander chez CJ', 'noir') + bouton('appro_preparer', 'Refaire le devis') + '</div><p class="petit doux">Créer la commande chez CJ ne coûte rien : tu vois le montant exact, puis tu paies.</p>';
    }
    if (ap.etat === 'creation') return h + '<p class="petit">La commande se crée chez CJ' + (cj.numero ? ' (' + esc(cj.numero) + ')' : '') + '.</p>' + erreur + '<div class="ap-actions">' + bouton('appro_commander', 'Reprendre', 'noir') + bouton('appro_annuler', 'Abandonner') + '</div>';
    if (ap.etat === 'a_payer') {
      h += '<div class="fiche">' + ligne('Chez CJ', lignes + (cj.numero ? ' <span class="doux petit mono">' + esc(cj.numero) + '</span>' : '')) + ligne('Transport', transport) + (cj.produits_usd != null ? ligne('Produits', '<span class="mono">' + usd2(cj.produits_usd) + '</span>') : '') + (cj.port_usd != null ? ligne('Port', '<span class="mono">' + usd2(cj.port_usd) + '</span>') : '') +
        (cj.ioss_usd ? ligne('TVA d\'import', '<span class="mono">' + usd2(cj.ioss_usd) + '</span>') : '') + ligne('À payer', '<strong class="mono">' + usd2(cj.montant_usd) + '</strong>') + '</div>' + erreur;
      return h + '<div class="ap-actions">' + '<button type="button" class="btn noir" data-action="appro-payer" data-id="' + c.id + '" data-montant="' + esc(cj.montant_usd) + '"' + (ap.bac_a_sable ? ' data-bac="1"' : '') + '>' + (ap.bac_a_sable ? 'Payer (bac à sable, rien n\'est débité)' : 'Payer ' + usd2(cj.montant_usd) + ' avec mon solde CJ') + '</button>' + bouton('appro_annuler', 'Abandonner') + '</div>';
    }
    if (ap.etat === 'paiement') return h + '<p class="petit">Le paiement est parti chez CJ et la réponse n\'est pas revenue. Rien n\'est rejoué : la tour relit la commande (dans les deux minutes) pour savoir s\'il est passé.</p><div class="ap-actions">' + bouton('appro_suivre', 'Relire maintenant') + '</div>';
    if (ap.etat === 'annulee_fournisseur') return h + '<p class="petit rouge-texte">CJ a annulé cette commande. Ton client, lui, a payé : recommande, ou rembourse-le.</p><div class="ap-actions">' + bouton('appro_commander', 'Recommander chez CJ', 'noir') + '</div>';
    // commandée, expédiée, livrée
    h += '<div class="fiche">' + ligne('Chez CJ', lignes + (cj.numero ? ' <span class="doux petit mono">' + esc(cj.numero) + '</span>' : '')) + (ap.cout ? ligne('Payé', '<strong class="mono">' + usd2(ap.cout.usd) + '</strong> <span class="doux">' + eur(ap.cout.eur) + (ap.par === 'auto' ? ', par Sami' : '') + '</span>') : '') +
      (cj.statut ? ligne('Chez le fournisseur', esc({ UNSHIPPED: 'En préparation', PENDING: 'En préparation', PROCESSING: 'En préparation', SHIPPED: 'Expédiée', DELIVERED: 'Livrée', UNPAID: 'Impayée' }[cj.statut] || cj.statut)) : '') + (cj.vu_le ? ligne('Dernier regard', esc(quand(cj.vu_le))) : '') + '</div>';
    return h + (ap.etat !== 'livree' ? '<div class="ap-actions">' + bouton('appro_suivre', 'Relire chez CJ') + (ap.bac_a_sable && ap.etat === 'payee' ? bouton('appro_simuler', 'Simuler l\'expédition', '', ' data-quoi="expediee"') : '') + (ap.bac_a_sable && ap.etat === 'expediee' ? bouton('appro_simuler', 'Simuler la livraison', '', ' data-quoi="livree"') : '') + '</div>' : '');
  }
  // une action sur la commande fournisseur : la réponse (même refusée) porte l'état à jour
  /* ── Sami, après la vente : la réclamation chez CJ (abîmé, manquant, faux, en panne, jamais arrivé) ── */
  const REC_CLASSE = { ouverte: 'jaune', terminee: 'vert', annulee: 'gris' };
  const REC_ETAT = { ouverte: 'Ouverte', terminee: 'Terminée', annulee: 'Annulée' };
  const ISSUE_NOM = { remboursement: 'Remboursement', renvoi: 'Renvoi d\'un nouveau colis', refus: 'Refusée' };
  function blocReclamation(c) {
    const r = c.reclamation;
    const prep = S.recPrep && S.recPrep.commande === c.id ? S.recPrep.options : null;
    const signaler = (texte) => '<div class="ap-actions"><button type="button" class="btn" data-action="rec-preparer" data-id="' + c.id + '">' + texte + '</button></div>';
    if (!r) {
      if (c.reclamation_non || !S.cj) return '';
      if (prep) return formReclamation(c, prep);
      return '<h3 class="titre-bloc">Un problème avec le colis ?</h3><p class="petit doux">Abîmé, incomplet, faux, en panne ou jamais arrivé : Sami prépare la réclamation chez CJ, tu l\'envoies d\'un clic et il suit la réponse.</p>' + signaler('Signaler un problème au fournisseur');
    }
    const cj = r.cj || {};
    const ligne = (a, b2) => '<div class="fiche-ligne"><span class="doux">' + a + '</span><span>' + b2 + '</span></div>';
    const pill = ' <span class="pill ' + (REC_CLASSE[r.etat] || 'gris') + '">' + esc(REC_ETAT[r.etat] || r.etat) + '</span>' + (r.non_lus ? ' <span class="pill rouge">' + r.non_lus + ' réponse' + (r.non_lus > 1 ? 's' : '') + ' de CJ</span>' : '');
    const decision = cj.issue === 'remboursement' ? '<strong class="mono">' + usd2(cj.rembourse_usd) + '</strong> remboursés' + (r.vers === 'plateforme' ? '' : ' sur ton solde CJ') : cj.issue === 'renvoi' ? 'Un nouveau colis part' + (cj.renvoi_commande ? ' <span class="mono petit">' + esc(cj.renvoi_commande) + '</span>' : '') : cj.issue === 'refus' ? '<span class="rouge-texte">Refusée par CJ</span>' : 'Close';
    let h = '<h3 class="titre-bloc">Réclamation au fournisseur' + pill + '</h3><div class="fiche">' +
      ligne('Le problème', esc(r.probleme_nom) + (r.raison ? '<br><span class="doux petit">chez CJ : ' + esc(r.raison.nom) + '</span>' : '')) +
      ligne('Demandé', esc(ISSUE_NOM[r.issue] || r.issue || '') + (r.issue === 'remboursement' ? '<br><span class="doux petit">' + (r.vers === 'plateforme' ? 'sur le moyen de paiement d\'origine' : 'sur ton solde CJ') + '</span>' : '')) +
      ((r.lignes || []).length ? ligne('Articles', (r.lignes || []).map((l) => l.quantite + ' × ' + esc(l.nom || 'article')).join(', ')) : '') +
      ligne('Chez CJ', cj.statut_nom ? esc(cj.statut_nom) : '<span class="doux">pas encore visible chez CJ, relue dans les deux heures</span>') +
      (r.etat === 'terminee' ? ligne('Décision', decision) : '') + ligne(r.etat === 'ouverte' ? 'Ouverte' : 'Ouverte le', esc(quand(r.ouverte_le))) + '</div>';
    if (r.adoptee) h += '<p class="petit doux">Cette réclamation était déjà ouverte chez CJ (dans Mon CJ, ou par un premier envoi) : Sami la suit.</p>';
    if (r.message) h += '<details class="groupe"><summary>Ton message à CJ' + ((r.images || []).length ? ' et ' + r.images.length + ' photo' + (r.images.length > 1 ? 's' : '') : '') + '</summary><p class="petit">' + esc(r.message) + '</p></details>';
    if ((r.fil || []).length) h += '<ol class="rec-fil">' + r.fil.map((m) => '<li class="' + (m.de === 'cj' ? 'de-cj' : 'de-moi') + '"><span class="doux petit">' + (m.de === 'cj' ? 'Support CJ' : 'Toi') + (m.le ? ', ' + esc(quand(m.le)) : '') + '</span><p>' + esc(m.texte) + '</p>' + (m.images || []).map((u, k) => '<a class="petit" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">photo ' + (k + 1) + '</a>').join(' ') + '</li>').join('') + '</ol>';
    if (r.etat === 'ouverte') {
      if (cj.id) h += '<form data-form="rec-repondre" data-id="' + c.id + '" class="formulaire rec-form"><label class="champ"><span>Répondre au support <span class="doux">en anglais</span></span><textarea name="message" rows="3" maxlength="500" required></textarea><span class="compteur doux petit">0/500</span></label><button class="btn" type="submit">Envoyer la réponse</button></form>';
      h += '<p class="petit doux">Le support de CJ répond en général sous un à trois jours ouvrés. Sami relit le fil toutes les deux heures et t\'écrit dès qu\'il bouge.</p><div class="ap-actions"><button type="button" class="btn" data-action="appro" data-op="reclamation_suivre" data-id="' + c.id + '">Relire chez CJ</button>' + (cj.id ? '<button type="button" class="btn" data-action="rec-annuler" data-id="' + c.id + '">Annuler la réclamation</button>' : '') + '</div>';
    }
    if (r.client) h += '<details class="groupe" open><summary>Le message pour le client</summary><p class="petit doux">À lui envoyer depuis ta boîte, ou en répondant à son message dans le service client.</p><pre class="modale-extrait" id="rec-client-' + c.id + '">' + esc(r.client) + '</pre><div class="video-actions"><button type="button" class="btn" data-action="copier-bloc" data-cible="rec-client-' + c.id + '">Copier le message</button></div></details>';
    if (r.etat !== 'ouverte' && !c.reclamation_non) h += prep ? formReclamation(c, prep, true) : signaler('Signaler un autre problème');
    return h;
  }
  function formReclamation(c, p, suite) {
    if (p.deja) return (suite ? '' : '<h3 class="titre-bloc">Réclamation au fournisseur</h3>') + '<p class="petit">Une réclamation est déjà ouverte chez CJ sur cette commande' + (p.deja.statut_nom ? ' (' + esc(p.deja.statut_nom.toLowerCase()) + ')' : '') + ', ouverte dans Mon CJ ou par un premier envoi. Sami peut la suivre ici, sans en ouvrir une seconde.</p><div class="ap-actions"><button type="button" class="btn noir" data-action="rec-adopter" data-id="' + c.id + '">La suivre dans la tour</button><button type="button" class="btn" data-action="rec-fermer" data-id="' + c.id + '">Plus tard</button></div>';
    const issues = p.issues.length ? p.issues : ['remboursement', 'renvoi'];
    const issue0 = issues.indexOf('remboursement') >= 0 ? 'remboursement' : issues[0], br = p.problemes[0].brouillons[issue0];
    const max = p.max || {};
    return (suite ? '' : '<h3 class="titre-bloc">Réclamation au fournisseur</h3>') + '<form data-form="reclamation" data-id="' + c.id + '" class="formulaire rec-form">' +
      '<label class="champ"><span>Le problème</span><select name="probleme" data-rec-change>' + p.problemes.map((x) => '<option value="' + esc(x.id) + '">' + esc(x.nom) + '</option>').join('') + '</select></label>' +
      '<fieldset class="champ rec-lignes"><legend>Les articles en cause</legend>' + p.produits.map((l) => '<label class="case"><input type="checkbox" name="ligne" value="' + esc(l.ligne) + '" checked> <span>' + esc(l.nom || l.sku || 'Article') + (l.prix_usd != null ? ' <span class="doux petit mono">' + usd2(l.prix_usd) + '</span>' : '') + '</span>' + (l.quantite > 1 ? ' <select name="q_' + esc(l.ligne) + '" aria-label="Combien sont en cause">' + Array.from({ length: Math.min(l.quantite, 20) }, (_, k) => '<option value="' + (k + 1) + '"' + (k + 1 === l.quantite ? ' selected' : '') + '>' + (k + 1) + ' sur ' + l.quantite + '</option>').join('') + '</select>' : '') + '</label>').join('') + '</fieldset>' +
      '<label class="champ"><span>La raison, dans la liste de CJ</span><select name="raison" required data-rec-raison><option value="">À choisir</option>' + p.raisons.map((x) => '<option value="' + x.id + '"' + (x.id === p.problemes[0].raison ? ' selected' : '') + '>' + esc(x.nom) + '</option>').join('') + '</select></label>' +
      '<fieldset class="champ"><legend>Ce que tu demandes</legend>' + issues.map((x) => '<label class="case"><input type="radio" name="issue" value="' + esc(x) + '" data-rec-change' + (x === issue0 ? ' checked' : '') + '> ' + esc(ISSUE_NOM[x] || x) + '</label>').join('') + '</fieldset>' +
      '<fieldset class="champ" data-rec-vers' + (issue0 === 'renvoi' ? ' hidden' : '') + '><legend>Le remboursement</legend><label class="case"><input type="radio" name="vers" value="solde" checked> Sur mon solde CJ <span class="doux">(le plus rapide)</span></label><label class="case"><input type="radio" name="vers" value="plateforme"> Sur le moyen de paiement d\'origine</label></fieldset>' +
      '<label class="champ"><span>Le message à CJ <span class="doux">en anglais, lu par leur support</span></span><textarea name="message" rows="5" maxlength="500" required>' + esc(br.en) + '</textarea><span class="compteur doux petit">' + br.en.length + '/500</span></label>' +
      '<p class="petit doux" data-rec-fr>En français : ' + esc(br.fr) + '</p>' +
      '<label class="champ"><span>Les photos du client <span class="doux">4 au plus : le produit, le colis, l\'étiquette</span></span><input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple></label>' +
      (max.total ? '<p class="petit doux">CJ rembourse au plus ' + usd2(max.total) + (max.produits != null ? ' : produits ' + usd2(max.produits) + (max.port ? ', port ' + usd2(max.port) : '') : '') + '.</p>' : '') +
      '<div class="ap-actions"><button class="btn noir" type="submit">Envoyer la réclamation à CJ</button><button type="button" class="btn" data-action="rec-fermer" data-id="' + c.id + '">Plus tard</button></div></form>';
  }
  // le brouillon suit le problème et ce qui est demandé, tant que Louis ne l'a pas réécrit
  function majBrouillonRec(f) {
    const p = S.recPrep && S.recPrep.options;
    if (!p || !f) return;
    const pb = p.problemes.find((x) => x.id === f.probleme.value) || p.problemes[0];
    const issue = ($('[name="issue"]:checked', f) || {}).value || 'remboursement';
    const tous = [];
    p.problemes.forEach((x) => { tous.push(x.brouillons.remboursement.en, x.brouillons.renvoi.en); });
    const br = pb.brouillons[issue] || pb.brouillons.remboursement;
    if (tous.indexOf(f.message.value) >= 0) {
      f.message.value = br.en;
      const cpt = $('.compteur', f.message.closest('.champ')); if (cpt) cpt.textContent = br.en.length + '/500';
      const fr = $('[data-rec-fr]', f); if (fr) fr.textContent = 'En français : ' + br.fr;
    }
    const v = $('[data-rec-vers]', f); if (v) v.hidden = issue === 'renvoi';
    // la raison de CJ suit le problème, tant que Louis ne l'a pas choisie lui-même
    const sel = f.raison;
    if (sel && (!sel.dataset.main || !sel.value)) sel.value = pb.raison != null ? String(pb.raison) : '';
  }
  // les photos d'une preuve : déposées dans le stockage de la boutique (JPEG), sans entrer dans ses images
  async function deposerPreuves(id, fichiers) {
    if (!fichiers.length) return [];
    const r = await agir('lien_envoi', { id, n: fichiers.length });
    const faits = [];
    for (let i = 0; i < fichiers.length; i++) {
      const blob = await preparerPhoto(fichiers[i]);
      const x = await fetch(r.envois[i].url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg', 'x-upsert': 'true' }, body: blob });
      if (!x.ok) throw new Error('Une photo n\'est pas partie (' + x.status + ') : réessaie.');
      faits.push(r.envois[i].chemin);
    }
    return faits;
  }
  /* ── le remboursement par Stripe, dans la fiche de la commande ── */
  const eurC = (centimes) => eur((Number(centimes) || 0) / 100);
  const RB_STATUT = { succeeded: ['vert', 'Parti'], pending: ['jaune', 'En attente'], requires_action: ['jaune', 'En attente'], failed: ['rouge', 'Échoué'], canceled: ['gris', 'Annulé'] };
  // Ce que Stripe sait du paiement : ses frais réels, ce qu'il pense du risque, le litige bancaire et ses preuves
  function blocPaiement(c) {
    const p = c.paiement;
    if (!p || (!p.lu_le && !p.litige)) return '';
    const l = p.litige;
    let h = '<h3 class="titre-bloc">Paiement' + (l && l.a_repondre ? ' <span class="pill rouge">Litige à traiter</span>' : l && !l.clos ? ' <span class="pill jaune">Litige en cours</span>' : p.risque ? ' <span class="pill jaune">Risque ' + esc(p.risque_nom) + '</span>' : '') + '</h3>';
    h += '<div class="fiche"><div class="fiche-ligne"><span class="doux">Frais de Stripe</span><span>' + (p.frais_reels ? '<span class="mono">' + eur(p.frais) + '</span> <span class="doux petit">réels</span>' : '<span class="doux petit">pas encore donnés par Stripe (estimés dans le pilotage)</span>') + '</span></div>' +
      (l ? '<div class="fiche-ligne"><span class="doux">Litige bancaire</span><span>' + esc(l.statut_nom) + ' · <span class="mono">' + eur(l.montant) + '</span></span></div>' + (l.echeance && l.a_repondre ? '<div class="fiche-ligne"><span class="doux">À traiter avant le</span><strong>' + esc(new Date(l.echeance).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' })) + '</strong></div>' : '') + (l.perte > 0 ? '<div class="fiche-ligne"><span class="doux">Repris par la banque</span><span class="mono">' + eur(l.perte) + '</span></div>' : '') : '') + '</div>';
    if (l) {
      h += '<div class="retard-bloc"><p class="petit">Ce que dit la banque : ' + esc(l.motif) + '.</p>';
      if (l.a_repondre) h += '<p class="petit">Réponds dans ton tableau de bord Stripe avant l\'échéance (ou accepte le litige) : passé cette date, la banque tranche pour le client. Le Comptoir ne répond jamais à ta place. Voici les preuves à y coller.</p>';
      else if (l.statut === 'under_review') h += '<p class="petit doux">Ta réponse est partie : la banque décide. Le Comptoir te prévient du résultat.</p>';
      if (l.preuves) h += '<pre class="modale-extrait" data-preuves>' + esc(l.preuves) + '</pre><div class="video-actions"><button type="button" class="btn" data-action="copier-preuves">Copier les preuves</button>' + (p.tableau ? '<a class="btn" href="' + esc(p.tableau) + '" target="_blank" rel="noopener">Ouvrir le paiement dans Stripe</a>' : '') + '</div>';
      h += '</div>';
    } else if (p.alerte) h += '<div class="retard-bloc"><p class="petit">' + esc(p.alerte.charAt(0).toUpperCase() + p.alerte.slice(1)) + '. Vérifie l\'adresse, l\'email et le montant avant de commander chez le fournisseur : Sami ne commande pas seul une commande comme celle-ci. En cas de doute, rembourse le client avant d\'expédier.</p></div>';
    return h + '<p class="petit doux">Relu chez Stripe ' + esc(p.lu_le ? quand(p.lu_le) : 'à l\'instant') + '. <button type="button" class="lien" data-action="releve-lire" data-id="' + c.id + '">Relire maintenant</button></p>';
  }
  function blocRemboursement(c) {
    const r = c.remboursement;
    if (!r) return '';
    let h = '<h3 class="titre-bloc">Remboursement' + (r.attente > 0 ? ' <span class="pill jaune">' + esc(eurC(r.attente)) + ' en attente</span>' : r.rendu > 0 ? ' <span class="pill ' + (r.reste === 0 ? 'gris' : 'contour') + '">' + (r.reste === 0 ? 'Tout est rendu' : esc(eurC(r.rendu)) + ' rendus') + '</span>' : '') + '</h3>';
    if (!r.possible) return h + '<p class="petit doux">' + esc(r.raison) + '</p>';
    if (!r.lu) return h + '<p class="petit doux">Stripe rend l\'argent sur le moyen de paiement du client. Tu choisis le montant, puis tu confirmes : rien ne part sans ton clic.</p><button type="button" class="btn" data-action="rb-lire" data-id="' + c.id + '">Rembourser…</button>';
    h += '<div class="fiche"><div class="fiche-ligne"><span class="doux">Payé chez Stripe</span><strong class="mono">' + esc(eurC(r.paye)) + '</strong></div><div class="fiche-ligne"><span class="doux">Déjà rendu</span><span class="mono">' + esc(eurC(r.rendu)) + '</span></div>' + (r.attente > 0 ? '<div class="fiche-ligne"><span class="doux">En attente chez Stripe</span><span class="mono">' + esc(eurC(r.attente)) + '</span></div>' : '') + '<div class="fiche-ligne"><span class="doux">Reste à rendre</span><strong class="mono">' + esc(eurC(r.reste)) + '</strong></div></div>';
    if (r.liste.length) h += '<ul class="rb-liste">' + r.liste.map((x) => { const st = RB_STATUT[x.statut] || ['gris', x.statut]; return '<li><span class="mono">' + esc(eurC(x.centimes)) + '</span><span class="pill ' + st[0] + '">' + st[1] + '</span><span class="doux petit">' + esc(quand(x.le)) + (x.par === 'stripe' ? ' · fait depuis Stripe' : '') + (x.attente ? ' · ' + esc(x.attente) : '') + (x.echec ? ' · ' + esc(x.echec) : '') + (x.motif ? ' · ' + esc(x.motif) : '') + (x.email === 'envoye' ? (x.statut === 'failed' ? ' · le client avait reçu l\'email de remboursement' : ' · client prévenu') : x.email === 'a_envoyer' ? ' · le client sera prévenu quand il partira' : x.email === 'non_parti' ? ' · email au client non parti' : '') + '</span></li>'; }).join('') + '</ul>';
    if (r.liste.some((x) => x.statut === 'failed') && r.reste > 0) h += '<p class="petit rouge-texte">Un remboursement a échoué : l\'argent est revenu sur ton solde Stripe, le client n\'a rien reçu. Relance-le ici, ou rends-le autrement (un virement) et préviens-le.</p>';
    if (r.en_cours) h += '<div class="retard-bloc"><p class="petit">' + (r.en_cours.doute ? 'Stripe n\'a pas répondu au remboursement de ' + esc(eurC(r.en_cours.centimes)) + ' lancé ' + esc(quand(r.en_cours.le)) + '. Il est peut-être parti : vérifie avant d\'en lancer un autre.' : 'Un remboursement de ' + esc(eurC(r.en_cours.centimes)) + ' est en cours.') + '</p><button type="button" class="btn petit noir" data-action="rb-lire" data-id="' + c.id + '">Vérifier chez Stripe</button></div>';
    else if (r.reste > 0) h += '<form data-form="rb-faire" data-id="' + c.id + '" data-reste="' + r.reste + '" class="formulaire rb-form"><div class="grille-2"><label class="champ"><span>Montant à rendre <span class="doux">en euros</span></span><input name="montant" inputmode="decimal" value="' + esc((r.reste / 100).toFixed(2).replace('.', ',')) + '" required></label><label class="champ"><span>Motif <span class="doux">pour toi</span></span><input name="motif" maxlength="120" placeholder="Rétractation, colis abîmé…"></label></div><label class="case"><input type="checkbox" name="prevenir" checked> Prévenir le client par email</label><button class="btn rouge" type="submit">Rembourser…</button></form>';
    return h + '<p class="petit doux">' + (r.mode === 'test' ? 'Paiement en mode test : aucun argent ne bouge. ' : '') + 'Lu chez Stripe ' + esc(quand(r.vu_le)) + '. <button type="button" class="lien" data-action="rb-lire" data-id="' + c.id + '">Relire</button></p>';
  }
  async function agirAppro(op, corps, bouton) {
    if (bouton) bouton.disabled = true;
    try {
      const r = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ op }, corps)) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 && d.connexion) { S.etat = { connecte: false }; rendre(); return; }
      if (d.commande) {
        const i = (S.commandes || []).findIndex((x) => x.id === d.commande.id);
        if (i >= 0) S.commandes[i] = Object.assign({}, S.commandes[i], d.commande);
        const z = $('#commandes'); if (z) z.innerHTML = tableCommandes(S.commandes, false);
        if (S.tiroirCmd === d.commande.id) ouvrirCommande(d.commande.id);
      }
      if (!r.ok) toast(d.erreur || 'Le Comptoir ne répond pas (' + r.status + ').', 'ko');
      else toast({ appro_commander: (d.commande.appro || {}).etat === 'a_payer' ? 'Commande créée chez CJ : vérifie le montant, puis paie' : 'Commande fournisseur à jour', appro_payer: (d.commande.appro || {}).bac_a_sable ? 'Paiement simulé (bac à sable) : rien n\'est débité' : 'Payée chez CJ', appro_annuler: 'Commande fournisseur abandonnée', appro_manuel: 'Notée comme commandée', appro_preparer: 'Devis refait', appro_simuler: 'Simulé' + (d.email ? ' · email ' + d.email : ''), appro_suivre: 'Relue chez CJ' + (d.email ? ' · email ' + d.email : ''), reclamation_ouvrir: d.note || 'Réclamation envoyée à CJ : Sami suit la réponse', reclamation_suivre: 'Relue chez CJ', reclamation_repondre: 'Réponse envoyée à CJ', reclamation_annuler: 'Réclamation annulée', releve_lire: 'Relu chez Stripe', remboursement_lire: d.doute ? 'Stripe ne montre pas encore ce remboursement : revérifie dans une minute' : 'Relu chez Stripe', remboursement_faire: (d.attente ? 'Remboursement en attente chez Stripe : ' + d.attente : d.total ? 'Commande remboursée' : 'Remboursement parti') + (d.email ? ' · email au client : ' + d.email : '') }[op] || 'Fait', 'ok');
      charger().then(majCoquille).catch(() => null);
      return d;
    } catch (x) { toast(x.message, 'ko'); }
    finally { if (bouton && bouton.isConnected) bouton.disabled = false; }
  }

  /* ── l'onglet Fournisseur de la boutique ── */
  function panneauFournisseur(b) {
    const a = b.appro;
    if (!a) return attenteEquipe('Sami arrive.');
    let h = '<div class="reseaux fournisseur"><p class="surtitre">Le fournisseur</p><p class="petit doux">Sami prépare chaque commande payée chez le fournisseur et suit le colis jusqu\'au client. Le paiement reste ton clic, le montant sous les yeux, sauf si tu allumes le mode automatique.</p>';
    if (!a.cle) {
      return h + '<div class="rx-bloc"><h3 class="titre-bloc">À la main pour l\'instant</h3><p class="petit">' + (a.manuel && a.manuel.url ? 'Chaque commande s\'ouvre avec l\'adresse du client, à recopier chez <a href="' + esc(a.manuel.url) + '" target="_blank" rel="noopener noreferrer">' + esc(a.manuel.nom || 'ton fournisseur') + '</a>. Tu y notes le coût payé et le numéro de suivi : le client est prévenu.' : 'Chaque commande s\'ouvre avec l\'adresse du client, à recopier chez ton fournisseur. Tu y notes le coût payé et le numéro de suivi : le client est prévenu.') + '</p>' +
        '<p class="petit">Avec une clé CJ Dropshipping (gratuite), Sami fait le devis, crée la commande, te montre le montant exact et suit le colis tout seul.</p><div class="video-actions"><a class="btn" href="#/reglages">Brancher ma clé CJ</a></div></div></div>';
    }
    if (!a.lie) {
      h += '<div class="rx-bloc"><h3 class="titre-bloc">Relier le produit à sa fiche CJ</h3>' + (a.pressentie ? '<p class="petit">Le comparatif de Sami a retenu une fiche CJ pour ce produit.</p><div class="video-actions"><button type="button" class="btn noir" data-action="ap-lier" data-pid="' + esc(a.pressentie) + '">Relier cette fiche</button></div>' : '<p class="petit">Cherche le produit dans le catalogue de CJ (en anglais, comme le catalogue).</p>') +
        '<form data-form="ap-chercher" class="ap-recherche" data-sans-sale><label class="champ"><span>Mots-clés en anglais</span><input name="mots" value="' + esc((S.apFiches && S.apFiches.mots) || a.mots_cles || '') + '" maxlength="80" required></label><button class="btn" type="submit">Chercher</button></form>';
      if (S.apFiches && S.apFiches.id === b.id) h += S.apFiches.fiches.length ? '<ul class="ap-fiches">' + S.apFiches.fiches.map((f) => '<li><span><strong>' + esc(f.nom) + '</strong><br><span class="doux petit">' + (f.prix_usd ? usd2(f.prix_usd) : '') + (f.listes ? ' · ' + milliers(f.listes) + ' boutiques la vendent' : '') + ' · <a href="' + esc(f.url) + '" target="_blank" rel="noopener noreferrer">voir chez CJ</a></span></span><button type="button" class="btn petit" data-action="ap-lier" data-pid="' + esc(f.pid) + '">Relier</button></li>').join('') + '</ul>' : '<p class="petit doux">Rien dans le catalogue pour ces mots.</p>';
      // (pas encore reliée : les messages au fournisseur servent déjà ; l'échantillon attend les variantes de la fiche)
      return h + '</div></div>' + blocsRelations(b, a, true);
    }
    // reliée : la fiche, la correspondance, les réglages
    h += '<div class="rx-bloc"><h3 class="titre-bloc">La fiche chez CJ ' + (a.pret ? '<span class="pill vert">Prête</span>' : '<span class="pill jaune">À confirmer</span>') + '</h3><div class="ap-fiche"><span><strong>' + esc(a.nom || 'Fiche ' + a.pid) + '</strong><br><span class="doux petit">' + (a.url ? '<a href="' + esc(a.url) + '" target="_blank" rel="noopener noreferrer">voir chez CJ</a>' : esc(a.pid)) + '</span></span><button type="button" class="btn petit" data-action="ap-delier">Délier</button></div>';
    if (a.trop) h += '<p class="petit rouge-texte">Trop de variantes pour une correspondance automatique : ce produit se commande à la main.</p>';
    else {
      h += '<form data-form="ap-correspondance" data-sans-sale><table class="table ap-table"><thead><tr><th>Dans ta boutique</th><th>Chez le fournisseur</th></tr></thead><tbody>' + a.combinaisons.map((x) => { const vid = a.correspondance[x.cle], st = a.veille && vid ? a.veille.stocks[vid] : undefined, vide = a.veille && vid && a.veille.ruptures.indexOf(vid) >= 0; return '<tr><td>' + esc(x.texte) + '</td><td><select name="v" data-cle="' + esc(x.cle) + '"><option value="">À choisir</option>' + a.variantes.map((v) => '<option value="' + esc(v.vid) + '"' + (vid === v.vid ? ' selected' : '') + '>' + esc(v.nom) + (v.prix_usd ? ' · ' + usd2(v.prix_usd) : '') + '</option>').join('') + '</select>' + (!vid ? '' : vide ? '<span class="ap-stock"><span class="pill rouge">Rupture chez CJ</span></span>' : st != null ? '<span class="ap-stock doux petit"><span class="mono">' + milliers(st) + '</span> en stock chez CJ</span>' : a.veille ? '<span class="ap-stock doux petit">stock non communiqué par CJ</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="petit doux">' + (a.confirme ? 'Correspondance confirmée. Si tu la changes, elle se confirme de nouveau.' : 'Vérifie chaque ligne : c\'est ce que le client recevra. Rien ne se commande tant que tu n\'as pas confirmé.') + '</p><div class="video-actions"><button class="btn ' + (a.confirme ? '' : 'noir') + '" type="submit">' + (a.confirme ? 'Enregistrer' : 'Confirmer la correspondance') + '</button></div></form>';
    }
    const VEILLE_QUOI = { hausse: 'prix en hausse', baisse: 'prix en baisse', rupture: 'en rupture', retiree: 'retirée de la fiche', retour: 'de nouveau en stock', disparue: 'la fiche ne répond plus' };
    h += '</div><div class="rx-bloc"><h3 class="titre-bloc">La veille du fournisseur</h3>' + (a.veille && a.veille.disparue ? '<p class="petit rouge-texte">La fiche CJ ne répond plus : elle a peut-être été retirée du catalogue. Relie le produit à une autre fiche.</p>' : '') +
      (a.ruptures.length ? '<p class="petit rouge-texte">En rupture chez CJ : ' + esc(a.combinaisons.filter((x) => a.ruptures.indexOf(x.cle) >= 0).map((x) => x.texte).join(', ')) + '. Cette variante ne peut pas être payée sur la boutique tant que le stock n\'est pas revenu.</p>' : '') +
      '<p class="petit doux">Une fois par jour, Sami relit le prix et le stock de chaque variante chez CJ, et te prévient par email si un prix bouge de plus de 5 % ou si une variante tombe en rupture.' + (a.veille ? ' Dernière veille : ' + esc(quand(a.veille.le)) + '.' : ' Première veille dans la journée.') + '</p>' +
      (a.veille && a.veille.faits.length ? '<ul class="ap-faits">' + a.veille.faits.map((f) => '<li><span class="doux petit">' + esc(quand(f.le)) + '</span> ' + esc((f.nom ? f.nom + ' : ' : '') + (VEILLE_QUOI[f.quoi] || f.quoi) + (f.avant ? ' (' + usd2(f.avant) + ' puis ' + usd2(f.apres) + ')' : '')) + '</li>').join('') + '</ul>' : '') +
      '<label class="case"><input type="checkbox" data-ap-ruptures' + (a.bloquer_ruptures ? ' checked' : '') + '> Ne pas laisser payer une variante en rupture chez le fournisseur</label>' +
      // « prévenez-moi du retour » : ce que la boutique propose devant une option en rupture, et qui attend quoi
      '<label class="case"><input type="checkbox" data-ap-retour' + (a.alerte_retour ? ' checked' : '') + '> <span>Proposer au client d\'être prévenu du retour en stock <span class="doux">(un seul email, puis son adresse est effacée)</span></span></label>' +
      (a.retour && a.alerte_retour && !a.retour.proposee && a.lie ? '<p class="petit doux">Pas encore proposé sur la boutique : la boîte mail de la tour n\'est pas branchée, l\'email promis ne pourrait pas partir.</p>' : '') +
      (a.retour && a.retour.total ? '<p class="petit"><strong>' + a.retour.total + ' client' + (a.retour.total > 1 ? 's attendent' : ' attend') + ' un retour en stock</strong> : ' + esc(a.retour.attente.slice(0, 6).map((x) => x.detail + ' (' + x.n + ')').join(', ')) + '. <span class="doux">Ils reçoivent leur email dès que CJ en a de nouveau au moins ' + a.retour.stock_min + '.</span></p>' : '') +
      (a.retour && a.retour.prevenus ? '<p class="petit doux">' + a.retour.prevenus + ' client' + (a.retour.prevenus > 1 ? 's ont déjà été prévenus' : ' a déjà été prévenu') + ' d\'un retour.</p>' : '') +
      '</div><div class="rx-bloc"><h3 class="titre-bloc">L\'expédition</h3><div class="grille-2"><label class="champ"><span>Départ</span><select data-ap-reglage="depuis">' + a.entrepots.map((p) => '<option value="' + esc(p) + '"' + (a.depuis === p ? ' selected' : '') + '>' + esc(paysFr(p)) + '</option>').join('') + '</select></label>' +
      '<label class="champ"><span>TVA d\'import <span class="doux">colis venant de hors d\'Europe</span></span><select data-ap-reglage="ioss"><option value="cj"' + (a.ioss === 'cj' ? ' selected' : '') + '>Payée par le guichet de CJ (rien à régler pour le client)</option><option value="mien"' + (a.ioss === 'mien' ? ' selected' : '') + '>Mon propre numéro IOSS</option><option value="aucun"' + (a.ioss === 'aucun' ? ' selected' : '') + '>Aucune (le client la paie à la livraison)</option></select></label></div>' +
      (a.ioss === 'mien' ? '<form data-form="ap-ioss" class="ap-recherche" data-sans-sale><label class="champ"><span>Mon numéro IOSS</span><input name="numero" value="' + esc(a.ioss_numero || '') + '" maxlength="12" placeholder="IM2500000000"></label><button class="btn" type="submit">Enregistrer</button></form>' : '') +
      '<p class="petit doux">Le transport pris est le moins cher que CJ propose' + (a.logistique ? ' ; tu as épinglé <strong>' + esc(a.logistique) + '</strong> <button type="button" class="lien" data-action="ap-desepingler">revenir au moins cher</button>' : '') + '. La TVA d\'import : à valider avec ton comptable.</p></div>';
    h += '<div class="rx-bloc"><h3 class="titre-bloc">Le mode automatique</h3><label class="interrupteur"><input type="checkbox" data-ap-auto' + (a.auto ? ' checked' : '') + (a.pret ? '' : ' disabled') + '><span class="glissiere" aria-hidden="true"></span><span>Sami commande et paie seul <span class="doux">avec le solde de ton compte CJ, sous tes plafonds. Éteint au départ.</span></span></label>' +
      '<form data-form="ap-plafonds" class="grille-2 ap-plafonds" data-sans-sale><label class="champ"><span>Plafond par commande <span class="doux">en dollars</span></span><input name="plafond_usd" inputmode="decimal" value="' + esc(a.plafond_usd) + '"></label><label class="champ"><span>Plafond par jour <span class="doux">en dollars</span></span><input name="plafond_jour_usd" inputmode="decimal" value="' + esc(a.plafond_jour_usd) + '"></label><button class="btn" type="submit">Enregistrer les plafonds</button></form>' +
      '<p class="petit doux">Au-dessus d\'un plafond, ou si le solde ne suffit pas, la commande t\'attend et tu reçois un email.</p><div class="video-actions"><button type="button" class="btn" data-action="ap-solde">Voir mon solde CJ</button>' + (S.apSolde != null ? '<span class="mono">' + usd2(S.apSolde) + '</span>' : '') + '</div></div>';
    return h + blocsRelations(b, a) + '</div>';
  }
  const ECH_CLASSE = { creation: 'jaune', a_payer: 'jaune', paiement: 'jaune', payee: 'vert', expediee: 'vert', livree: 'vert-plein', annulee: 'gris', erreur: 'rouge' };
  const PAYS_ECH = ['FR', 'BE', 'CH', 'LU', 'DE', 'ES', 'IT', 'NL', 'PT', 'GP', 'MQ', 'GF', 'RE', 'YT'];
  function blocsRelations(b, a, sansFiche) {
    const rel = a.relations;
    if (!rel) return '';
    if (sansFiche) return '<div class="rx-bloc" id="echantillon"><h3 class="titre-bloc">Recevoir un échantillon</h3><p class="petit doux">Relie d\'abord le produit à sa fiche CJ (ci-dessus) : le prix de l\'échantillon et son port viennent des variantes de la fiche.</p></div>' + blocMessagesFournisseur(rel);
    const ligne = (x, y) => '<div class="fiche-ligne"><span class="doux">' + x + '</span><span>' + y + '</span></div>';
    const dv = S.echDevis && S.echDevis.id === b.id ? S.echDevis.devis : null;
    const ad = (dv && dv.adresse) || (S.echAdresse && S.echAdresse.id === b.id ? S.echAdresse.adresse : null) || rel.adresse || {};
    const pays = PAYS_ECH.concat(ad.pays && PAYS_ECH.indexOf(ad.pays) < 0 ? [ad.pays] : []);
    let h = '<div class="rx-bloc" id="echantillon"><h3 class="titre-bloc">Recevoir un échantillon</h3><p class="petit doux">Tiens le produit en main avant de le vendre : sa qualité, son emballage, et de vraies photos et vidéos pour la boutique. Le prix d\'abord, puis la commande chez CJ, payée sur ton clic.</p>' +
      '<form data-form="echantillon" class="formulaire ech-form" data-sans-sale><div class="grille-2"><label class="champ"><span>Variante</span><select name="vid" required>' + (a.variantes.length > 1 ? '<option value="">À choisir</option>' : '') + a.variantes.map((v) => '<option value="' + esc(v.vid) + '"' + (dv && dv.vid === v.vid ? ' selected' : '') + '>' + esc(v.nom) + (v.prix_usd ? ' · ' + usd2(v.prix_usd) : '') + '</option>').join('') + '</select></label>' +
      '<label class="champ"><span>Quantité</span><select name="quantite">' + [1, 2, 3].map((n) => '<option value="' + n + '"' + ((dv ? dv.quantite : 1) === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label></div>' +
      '<div class="grille-2"><label class="champ"><span>Nom</span><input name="nom" value="' + esc(ad.nom || '') + '" maxlength="60" required autocomplete="name"></label><label class="champ"><span>Téléphone <span class="doux">pour le livreur</span></span><input name="telephone" value="' + esc(ad.telephone || '') + '" maxlength="20" required autocomplete="tel" inputmode="tel"></label></div>' +
      '<label class="champ"><span>Adresse</span><input name="ligne1" value="' + esc(ad.ligne1 || '') + '" maxlength="200" required autocomplete="address-line1"></label>' +
      '<label class="champ"><span>Complément <span class="doux">facultatif</span></span><input name="ligne2" value="' + esc(ad.ligne2 || '') + '" maxlength="200" autocomplete="address-line2"></label>' +
      '<div class="grille-3"><label class="champ"><span>Code postal</span><input name="cp" value="' + esc(ad.cp || '') + '" maxlength="12" required autocomplete="postal-code"></label><label class="champ"><span>Ville</span><input name="ville" value="' + esc(ad.ville || '') + '" maxlength="60" required autocomplete="address-level2"></label><label class="champ"><span>Pays</span><select name="pays">' + pays.map((x) => '<option value="' + esc(x) + '"' + ((ad.pays || 'FR') === x ? ' selected' : '') + '>' + esc(paysFr(x)) + '</option>').join('') + '</select></label></div>' +
      '<div class="video-actions"><button class="btn' + (dv ? '' : ' noir') + '" type="submit">' + (dv ? 'Revoir le prix' : 'Voir le prix') + '</button></div></form>';
    if (dv) h += '<div class="fiche ech-devis">' + ligne('Produit', dv.quantite + ' × ' + esc(dv.variante) + ' <span class="mono">' + usd2(dv.produits_usd) + '</span>') + ligne('Port', esc(dv.logistique) + ' depuis ' + esc(paysFr(dv.depuis)) + (dv.delai ? ' (' + esc(dv.delai) + ' jours)' : '') + ' <span class="mono">' + usd2(dv.port_usd) + '</span>') + ligne('Total', '<strong class="mono">' + usd2(dv.total_usd) + '</strong> <span class="doux">environ ' + eur(dv.total_eur) + '</span>') + '</div>' +
      '<div class="video-actions"><button type="button" class="btn noir" data-action="ech-commander">Commander l\'échantillon</button></div><p class="petit doux">Créer la commande chez CJ ne coûte rien : tu vois ensuite le montant exact (avec la TVA d\'import s\'il y en a), puis tu paies avec ton solde CJ.</p>';
    if (rel.echantillons.length) h += '<ul class="ech-liste">' + rel.echantillons.map(carteEchantillon).join('') + '</ul>';
    h += '</div>';
    return h + blocMessagesFournisseur(rel);
  }
  function blocMessagesFournisseur(rel) {
    const ms = rel.messages;
    let h = '';
    h += '<div class="rx-bloc"><h3 class="titre-bloc">Écrire au fournisseur</h3><p class="petit doux">' + esc(ms.ou) + ' Les messages reprennent les chiffres de ta boutique ; c\'est toi qui les envoies.</p>' +
      ms.messages.map((m) => '<details class="groupe"><summary>' + esc(m.titre) + '</summary><p class="petit doux">' + esc(m.pourquoi) + '</p><pre class="modale-extrait" id="msg-f-' + esc(m.id) + '">' + esc(m.en) + '</pre><p class="petit doux">En français : ' + esc(m.fr) + '</p><div class="video-actions"><button type="button" class="btn" data-action="copier-bloc" data-cible="msg-f-' + esc(m.id) + '">Copier le message</button></div></details>').join('') + '</div>';
    return h;
  }
  function carteEchantillon(x) {
    const l = (x.lignes || [])[0] || {}, cj = x.cj || {};
    const bt = (op, texte, classe) => '<button type="button" class="btn petit ' + (classe || '') + '" data-action="ech" data-op="' + op + '" data-ech="' + x.id + '">' + texte + '</button>';
    let gestes = '';
    if (x.etat === 'a_payer') gestes = '<button type="button" class="btn petit noir" data-action="ech-payer" data-ech="' + x.id + '" data-montant="' + esc(cj.montant_usd) + '">Payer ' + usd2(cj.montant_usd) + ' avec mon solde CJ</button>' + bt('echantillon_annuler', 'Annuler');
    else if (x.etat === 'creation' || x.etat === 'erreur') gestes = bt('echantillon_reprendre', 'Reprendre', 'noir') + bt('echantillon_annuler', 'Annuler');
    else if (['paiement', 'payee', 'expediee'].indexOf(x.etat) >= 0) gestes = bt('echantillon_suivre', x.etat === 'paiement' ? 'Relire maintenant' : 'Relire chez CJ');
    const suivi = cj.suivi ? ' · suivi ' + (cj.suivi_url ? '<a href="' + esc(cj.suivi_url) + '" target="_blank" rel="noopener noreferrer">' + esc(cj.suivi) + '</a>' : '<span class="mono">' + esc(cj.suivi) + '</span>') : '';
    return '<li><div><strong>' + (l.quantite || 1) + ' × ' + esc(l.nom || 'échantillon') + '</strong> <span class="pill ' + (ECH_CLASSE[x.etat] || 'gris') + '">' + esc(x.etat_nom) + '</span><br><span class="doux petit">' + esc(quand(x.created_at)) + (cj.numero ? ' · <span class="mono">' + esc(cj.numero) + '</span>' : '') + (cj.montant_usd != null && x.etat !== 'a_payer' ? ' · ' + usd2(cj.montant_usd) : x.devis ? ' · devis ' + usd2(x.devis.total_usd) : '') + suivi + '</span>' +
      (x.etat === 'paiement' ? '<br><span class="petit">Le paiement est parti et la réponse de CJ ne l\'est pas : rien n\'est rejoué, la tour relit la commande.</span>' : '') + (x.erreur ? '<br><span class="petit rouge-texte">' + esc(x.erreur) + '</span>' : '') + '</div>' + (gestes ? '<div class="ech-gestes">' + gestes + '</div>' : '') + '</li>';
  }
  async function agirEch(op, corps, bouton, texte) {
    if (bouton) bouton.disabled = true;
    // (un échantillon ne change pas la boutique elle-même : le panneau se redessine à la main)
    try { const r = await agir(op, Object.assign({ id: S.b.id }, corps)); appliquer(r.boutique); majPanneau(); if (texte) toast(texte, 'ok'); return r; }
    catch (x) { toast(x.message, 'ko'); if (bouton && bouton.isConnected) bouton.disabled = false; return null; }
  }
  async function apRegler(reglage, texte) {
    const r = await agir('appro_regler', { id: S.b.id, reglage });
    S.sale = false; appliquer(r.boutique); majOnglets(); if (texte) toast(texte, 'ok');
  }

  /* ── le pilotage : les vrais chiffres, ce qui demande Louis ── */
  const pct1 = (n) => (n == null ? 'n. c.' : String(n).replace('.', ',') + ' %');
  const eur0 = (n) => Math.round(Number(n) || 0).toLocaleString('fr-FR') + ' €';
  const jourCourt = (j) => new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const jourLong2 = (j) => new Date(j + 'T12:00:00Z').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const PI_NIVEAU = { urgent: ['rouge', 'Urgent'], attention: ['jaune', 'À voir'], info: ['gris', 'Info'] };
  async function chargerPilotage() {
    try { S.pi = await lire('pilotage', { jours: S.piJours || 30 }); if (S.vue === 'pilotage') rendrePilotage(); }
    catch (e) { const z = $('#pilotage'); if (z) z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }
  // 90 jours se lisent par semaine (treize colonnes), 7 et 30 jours par jour
  function serieAffichee(bilan) {
    if (bilan.jours <= 30) return bilan.serie.map((j) => Object.assign({ nom: jourLong2(j.jour), court: jourCourt(j.jour) }, j));
    const out = [];
    bilan.serie.forEach((j, k) => {
      const i = Math.floor(k / 7);
      if (!out[i]) out[i] = { jour: j.jour, nom: 'Semaine du ' + jourCourt(j.jour), court: jourCourt(j.jour), commandes: 0, ca: 0, marge: 0, couts: 0, pub: 0 };
      ['commandes', 'ca', 'marge', 'couts', 'pub'].forEach((x) => { out[i][x] += j[x]; });
    });
    return out;
  }
  function tuile(label, valeur, note, classe) { return '<div class="pi-tuile ' + (classe || '') + '"><span class="pi-label">' + esc(label) + '</span><strong class="pi-valeur">' + valeur + '</strong>' + (note ? '<span class="pi-note">' + note + '</span>' : '') + '</div>'; }
  function rendrePilotage() {
    const z = $('#pilotage'), d = S.pi;
    if (!z || !d) return;
    const bl = d.bilan, t = bl.total;
    const periodes = '<div class="pi-periodes" role="group" aria-label="Période">' + [7, 30, 90].map((n) => '<button type="button" class="pi-periode" data-action="pi-jours" data-jours="' + n + '" aria-pressed="' + (bl.jours === n) + '">' + n + ' jours</button>').join('') + '</div>';
    let h = '<div class="pi-barre">' + periodes + '<label class="interrupteur pi-point"><input type="checkbox" data-pi-point' + (d.point_matin ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Le point du matin par email</span></label><label class="interrupteur pi-point"><input type="checkbox" data-pi-retard' + (d.retard_auto ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Prévenir seul les clients en retard</span></label></div>';
    // ce qui demande Louis
    h += '<section class="carte-blanche pi-bloc"><h2>À faire</h2>' + (d.alertes.length ? '<ul class="pi-alertes">' + d.alertes.map((a) => '<li><span class="pill ' + PI_NIVEAU[a.niveau][0] + '">' + PI_NIVEAU[a.niveau][1] + '</span><span><strong>' + esc(a.titre) + '</strong>' + (a.detail ? '<br><span class="doux petit">' + esc(a.detail) + '</span>' : '') + '</span><span class="pi-gestes">' + (a.action ? '<button type="button" class="btn petit noir" data-action="pi-action" data-cle="' + esc(a.cle) + '">' + esc(a.action.texte) + '</button>' : '') + '<a class="btn petit" href="' + esc(a.lien) + '">Ouvrir</a></span></li>').join('') + '</ul>' : '<p class="doux">Rien ne t\'attend : les commandes sont passées, les clients ont leur réponse.</p>') + '</section>';
    // les chiffres de la période
    const reels = t.commandes ? (t.couts_reels === t.commandes ? 'coût fournisseur réel' : t.couts_reels ? 'coût réel sur ' + t.couts_reels + ' sur ' + t.commandes + ', prévu sinon' : 'coût fournisseur prévu') : '';
    h += '<section class="pi-tuiles">' + tuile('Ventes', eur(t.ca), t.commandes + ' commande' + (t.commandes > 1 ? 's' : '') + (t.panier_moyen ? ' · panier moyen ' + eur(t.panier_moyen) : '')) +
      tuile('Marge avant pub', eur(t.marge), (t.taux_marge != null ? pct1(t.taux_marge) + ' des ventes' : '') + (reels ? ' · ' + reels : '')) +
      tuile('Pub', eur(t.pub), t.pub > 0 ? (t.roas ? 'ROAS ' + String(t.roas).replace('.', ',') : '') + (t.cout_par_commande ? ' · ' + eur(t.cout_par_commande) + ' par commande' : '') : 'à noter plus bas, boutique par boutique') +
      tuile('Résultat après pub', eur(t.resultat), t.remboursees ? t.remboursees + ' remboursée' + (t.remboursees > 1 ? 's' : '') + ' (' + pct1(t.taux_remboursement) + ')' : 'avant tes charges et tes cotisations', t.resultat < 0 ? 'perte' : '') + '</section>';
    // les ventes et la marge, jour par jour
    const serie = serieAffichee(bl);
    h += '<section class="carte-blanche pi-bloc"><div class="pi-titre"><h2>Ventes et marge ' + (bl.jours > 30 ? 'par semaine' : 'par jour') + '</h2><ul class="pi-legende" aria-label="Légende"><li><span class="pi-cle pi-cle-marge" aria-hidden="true"></span>Marge</li><li><span class="pi-cle pi-cle-couts" aria-hidden="true"></span>Coûts <span class="doux">fournisseur, paiement' + (bl.assujetti ? ', TVA' : '') + '</span></li></ul></div>' +
      (t.commandes ? '<div class="pi-graphe" id="pi-graphe" tabindex="-1"></div><details class="pi-table-vue"><summary>Voir les chiffres</summary><div class="table-defile"><table class="table"><thead><tr><th>' + (bl.jours > 30 ? 'Semaine' : 'Jour') + '</th><th class="droite">Commandes</th><th class="droite">Ventes</th><th class="droite">Coûts</th><th class="droite">Marge</th><th class="droite">Pub</th></tr></thead><tbody>' +
        serie.filter((j) => j.commandes || j.pub).map((j) => '<tr><td>' + esc(j.nom) + '</td><td class="droite mono">' + j.commandes + '</td><td class="droite mono">' + eur(j.ca) + '</td><td class="droite mono">' + eur(j.couts) + '</td><td class="droite mono">' + eur(j.marge) + '</td><td class="droite mono">' + (j.pub ? eur(j.pub) : '') + '</td></tr>').join('') + '</tbody></table></div></details>' : '<p class="doux">Pas encore de commande sur cette période.</p>') + '</section>';
    // l'entonnoir
    if (t.vues) h += '<section class="carte-blanche pi-bloc"><h2>Du visiteur à la commande</h2><ol class="pi-entonnoir">' + [['Visites', t.vues], ['Paniers', t.paniers], ['Paiements ouverts', t.paiements], ['Commandes', t.commandes]].map(([nom, n], k, xs) => '<li><span class="pi-label">' + nom + '</span><strong class="pi-valeur">' + milliers(n) + '</strong><span class="pi-note">' + (k ? (xs[0][1] && n <= xs[0][1] ? pct1(Math.round((n / xs[0][1]) * 1000) / 10) + ' des visites' : xs[0][1] ? 'plus que de visites comptées' : '') : 'sur la période') + '</span></li>').join('') + '</ol>' +
      (t.commandes > t.vues ? '<p class="petit doux">Plus de commandes que de visites : une partie des visites n\'est pas comptée (comptage récent, bloqueur de publicité, achat depuis un lien direct vers le paiement). Les taux de passage reviendront quand les deux se suivront.</p>' : '') + '</section>';
    // boutique par boutique
    h += '<section class="carte-blanche pi-bloc"><h2>Par boutique</h2>' + (bl.boutiques.length ? '<div class="table-defile"><table class="table pi-boutiques"><thead><tr><th>Boutique</th><th class="droite">Commandes</th><th class="droite">Ventes</th><th class="droite">Marge</th><th class="droite">Pub</th><th class="droite">Résultat</th><th>Livraison</th></tr></thead><tbody>' +
      bl.boutiques.map((x) => '<tr><td><a href="#/b/' + x.id + '"><strong>' + esc(x.nom) + '</strong></a>' + (x.vues ? '<br><span class="doux petit">' + milliers(x.vues) + ' visites' + (x.conversion != null ? ' · ' + pct1(x.conversion) + ' achètent' : '') + '</span>' : '') + '</td><td class="droite mono">' + x.commandes + '</td><td class="droite mono">' + eur(x.ca) + '</td>' +
        '<td class="droite"><span class="mono">' + eur(x.marge) + '</span><br><span class="doux petit">' + (x.taux_marge != null ? pct1(x.taux_marge) : '') + (x.prevu.taux_marge ? ' · prévu ' + pct1(x.prevu.taux_marge) : '') + '</span></td>' +
        '<td class="droite"><span class="mono">' + eur(x.pub) + '</span>' + (x.roas ? '<br><span class="doux petit">ROAS ' + String(x.roas).replace('.', ',') + (x.prevu.roas_seuil ? ' · seuil ' + String(x.prevu.roas_seuil).replace('.', ',') : '') + '</span>' : '') + '</td>' +
        '<td class="droite mono' + (x.resultat < 0 ? ' rouge-texte' : '') + '">' + eur(x.resultat) + '</td><td>' + (x.delai_livraison != null ? String(x.delai_livraison).replace('.', ',') + ' j réels' : x.delai_expedition != null ? 'expédiée en ' + String(x.delai_expedition).replace('.', ',') + ' j' : '<span class="doux">pas encore mesurée</span>') + '<br><span class="doux petit">promis ' + x.promis.jours_min + ' à ' + x.promis.jours_max + ' j ouvrés</span></td></tr>').join('') + '</tbody></table></div>' +
      '<form data-form="pi-pub" class="pi-pub"><label class="champ"><span>Noter la pub dépensée</span><select name="id">' + bl.boutiques.map((x) => '<option value="' + x.id + '">' + esc(x.nom) + '</option>').join('') + '</select></label><label class="champ"><span>Jour</span><input type="date" name="jour" value="' + esc(d.aujourdhui) + '" max="' + esc(d.aujourdhui) + '" required></label><label class="champ"><span>Montant <span class="doux">en euros, toutes régies</span></span><input name="montant" inputmode="decimal" placeholder="25,00" required></label><button class="btn" type="submit">Noter</button></form>' +
      '<p class="petit doux">La pub n\'est pas relevée toute seule : note ce que Meta, TikTok ou Google t\'ont facturé ce jour-là (zéro efface la saisie). Frais de paiement : ' + (t.commandes && t.frais_reels === t.commandes ? 'les frais réels de Stripe, lus sur chaque commande' : (t.frais_reels ? 'réels sur ' + t.frais_reels + ' commande' + (t.frais_reels > 1 ? 's' : '') + ' sur ' + t.commandes + ' (lus chez Stripe), sinon ' : '') + esc(bl.hypotheses.paiement)) + '.' + (t.litiges > 0 ? ' Litiges bancaires : ' + eur(t.litiges) + ' repris sur la période, déduits de la marge.' : '') + '</p>' : '<p class="doux">Aucune boutique en ligne pour l\'instant.</p>') + '</section>';
    // commande par commande
    if (bl.commandes.length) h += '<section class="carte-blanche pi-bloc"><h2>Commande par commande</h2><div class="table-defile"><table class="table"><thead><tr><th>N°</th><th>Date</th><th>Boutique</th><th class="droite">Ventes</th><th class="droite">Fournisseur</th><th class="droite">Paiement</th><th class="droite">Marge</th></tr></thead><tbody>' +
      bl.commandes.slice(0, S.piTout ? 80 : 15).map((x) => '<tr><td class="mono"><button type="button" class="lien" data-action="voir-commande" data-id="' + x.id + '">' + esc(x.numero) + '</button></td><td>' + esc(quand(x.le)) + '</td><td>' + esc(x.boutique) + '</td><td class="droite mono">' + (x.statut === 'remboursee' ? '<span class="pill gris">remboursée</span>' : eur(x.ca)) + '</td><td class="droite"><span class="mono">' + eur(x.fournisseur) + '</span>' + (x.reel ? '' : ' <span class="pill contour" title="Pas encore payée au fournisseur : coût prévu par le comparatif">prévu</span>') + '</td><td class="droite mono">' + eur(x.paiement) + '</td><td class="droite"><span class="mono' + (x.marge < 0 ? ' rouge-texte' : '') + '">' + eur(x.marge) + '</span>' + (x.taux != null ? '<br><span class="doux petit">' + pct1(x.taux) + '</span>' : '') + '</td></tr>').join('') + '</tbody></table></div>' + (bl.commandes.length > 15 && !S.piTout ? '<button type="button" class="btn petit" data-action="pi-tout">Voir les ' + bl.commandes.length + ' dernières commandes</button>' : '') + '</section>';
    h += '<section class="carte-blanche pi-bloc" id="pi-registres">' + blocRegistres() + '</section>';
    h += '<section class="carte-blanche pi-bloc" id="pi-chaine">' + blocChaine() + '</section>';
    z.innerHTML = h;
    if (t.commandes) dessinerSerie($('#pi-graphe'), serie);
    if (!S.registres) chargerRegistres();
  }
  // La chaîne : l'heure de son dernier passage, et l'état de chacun de ses services
  function blocChaine() {
    const bt = (S.pi || {}).battement;
    if (!bt || !bt.connu) return '<div class="pi-titre"><h2>La chaîne</h2></div><p class="doux petit">Pas encore de passage noté. La chaîne passe toutes les cinq minutes : elle fait avancer les boutiques, les commandes, les emails et le suivi des colis.</p>';
    const duree = (min) => (min < 1 ? 'moins d\'une minute' : min < 90 ? min + ' min' : min < 2880 ? Math.round(min / 60) + ' h' : Math.round(min / 1440) + ' jours');
    const depuis = (d) => duree(Math.max(0, Math.round((Date.now() - Date.parse(d)) / 60000)));
    const rates = bt.services.filter((x) => !x.ok), pannes = rates.filter((x) => x.suite >= 3);
    const tete = bt.arretee ? ['rouge', 'Arrêtée'] : pannes.length ? ['rouge', pannes.length > 1 ? pannes.length + ' services en panne' : 'Un service en panne'] : rates.length ? ['jaune', 'Un raté à surveiller'] : ['vert', 'Tout tourne'];
    const ligne = (x) => '<li class="' + (x.ok ? 'ok' : x.suite >= 3 ? 'panne' : 'attention') + '"><span class="sante-etat">' + (x.ok ? 'Bon' : x.suite >= 3 ? 'En panne' : 'Raté') + '</span><span class="sante-texte"><strong>' + esc(x.nom.charAt(0).toUpperCase() + x.nom.slice(1)) + '</strong>' +
      '<span class="doux petit">' + esc(x.ok ? (x.le ? 'dernier passage réussi ' + quand(x.le) : '') + (x.ms >= 1000 ? ' · ' + Math.round(x.ms / 1000) + ' s' : '') : 'en échec depuis ' + depuis(x.depuis || x.le) + ' (' + x.suite + ' passage' + (x.suite > 1 ? 's' : '') + ' de suite) : ' + (x.erreur || 'erreur inconnue')) + '</span></span></li>';
    return '<div class="pi-titre"><h2>La chaîne</h2><span class="pill ' + tete[0] + '">' + esc(tete[1]) + '</span></div>' +
      '<p class="petit">' + (bt.arretee ? '<strong>Aucun passage depuis ' + esc(duree(bt.age_min)) + '.</strong> Elle passe toutes les cinq minutes : tant qu\'elle est arrêtée, les commandes ne partent pas chez le fournisseur, les colis ne sont pas suivis et les emails automatiques ne partent pas. Les boutiques restent en ligne, les paiements passent et la confirmation de commande part quand même. À regarder chez Vercel : les journaux de la fonction « api/comptoir ».'
        : 'Dernier passage il y a ' + esc(duree(bt.age_min)) + ', en ' + Math.max(1, Math.round(bt.duree_ms / 1000)) + ' s' + (bt.lente ? ' (<strong>long</strong> : la limite du serveur est à 300 s)' : '') + '. ' + (rates.length ? '' : esc(bt.services.length + ' services, tous réussis.'))) + '</p>' +
      (rates.length ? '<ul class="sante-points">' + rates.map(ligne).join('') + '</ul>' : '') +
      '<details class="pi-table-vue"><summary>Voir les ' + bt.services.length + ' services</summary><ul class="sante-points">' + bt.services.map(ligne).join('') + '</ul></details>' +
      '<p class="petit doux">La chaîne passe toutes les cinq minutes. Un service qui échoue trois passages de suite t\'arrive par email (un rappel par jour, et un mot quand il repart). Si la chaîne elle-même s\'arrête, c\'est l\'horloge du studio qui te prévient.</p>';
  }
  // Les registres du micro-entrepreneur : le livre des recettes et le registre des achats, tirés des commandes
  async function chargerRegistres(annee) {
    try { const r = await lire('registres', annee ? { annee } : {}); S.registres = r.registres; S.registresAnnees = r.annees; }
    catch (e) { S.registres = { erreur: e.message }; }
    const z = $('#pi-registres'); if (z) z.innerHTML = blocRegistres();
  }
  function blocRegistres() {
    const r = S.registres, titre = '<div class="pi-titre"><h2>Tes registres</h2>' + (r && !r.erreur && (S.registresAnnees || []).length ? '<div class="pi-periodes" role="group" aria-label="Année">' + S.registresAnnees.map((a) => '<button type="button" class="pi-periode" data-action="registres-annee" data-annee="' + a + '" aria-pressed="' + (a === r.annee) + '">' + a + '</button>').join('') + '</div>' : '') + '</div>';
    if (!r) return titre + '<p class="doux petit">Lecture des commandes…</p>';
    if (r.erreur) return titre + '<p class="doux petit">' + esc(r.erreur) + '</p>';
    const lien = (quoi, mois, texte) => '<a class="' + (mois ? 'lien' : 'btn') + '" href="' + esc(API + '?op=registre&quoi=' + quoi + '&annee=' + r.annee + (mois ? '&mois=' + mois : '')) + '" download>' + texte + '</a>';
    const pc = r.pieces || { factures: 0, avoirs: 0, parties: 1, par_mois: {}, manque: [] }, nb = (n, un, plusieurs) => n + ' ' + (n > 1 ? plusieurs : un);
    const liasse = (mois, texte, partie) => '<a class="' + (mois ? 'lien' : 'btn') + '" href="' + esc(API + '?op=factures_pdf&annee=' + r.annee + (mois ? '&mois=' + mois : '') + (partie ? '&partie=' + partie : '')) + '" download>' + texte + '</a>';
    const utiles = r.mois.filter((m) => m.ventes || m.rendu || m.achats_n || pc.par_mois[m.mois]);
    return titre + '<p class="petit doux">Le livre des recettes (chaque encaissement, chaque remboursement) et le registre des achats (chaque commande payée au fournisseur), tirés de tes commandes. Les montants sont ceux payés par tes clients, frais de Stripe non déduits.</p>' +
      (utiles.length ? '<div class="table-defile"><table class="table"><thead><tr><th>' + r.annee + '</th><th class="droite">Ventes</th><th class="droite">Encaissé</th><th class="droite">Remboursé</th><th class="droite">Net</th><th class="droite">Achats fournisseur</th><th>Fichiers du mois</th></tr></thead><tbody>' +
        utiles.map((m) => '<tr><td>' + esc(m.nom.charAt(0).toUpperCase() + m.nom.slice(1)) + '</td><td class="droite mono">' + m.ventes + '</td><td class="droite mono">' + eur(m.encaisse) + '</td><td class="droite mono">' + (m.rendu ? eur(m.rendu) : '') + '</td><td class="droite mono"><strong>' + eur(m.net) + '</strong></td><td class="droite mono">' + (m.achats_n ? eur(m.achats) : '') + '</td><td>' + lien('recettes', m.mois, 'Recettes') + (m.achats_n ? ' · ' + lien('achats', m.mois, 'Achats') : '') + (pc.par_mois[m.mois] ? ' · ' + (pc.par_mois[m.mois] > pc.par_fichier ? Array.from({ length: Math.ceil(pc.par_mois[m.mois] / pc.par_fichier) }, (x, k) => liasse(m.mois, 'Factures ' + (k + 1), k + 1)).join(' · ') : liasse(m.mois, 'Factures')) : '') + '</td></tr>').join('') +
        '</tbody><tfoot><tr><td><strong>Année</strong></td><td></td><td class="droite mono">' + eur(r.encaisse) + '</td><td class="droite mono">' + (r.rendu ? eur(r.rendu) : '') + '</td><td class="droite mono"><strong>' + eur(r.net) + '</strong></td><td class="droite mono">' + (r.achats ? eur(r.achats) : '') + '</td><td></td></tr></tfoot></table></div>' : '<p class="doux">Aucun encaissement en ' + r.annee + '.</p>') +
      '<div class="video-actions">' + lien('recettes', null, 'Livre des recettes ' + r.annee) + lien('achats', null, 'Registre des achats ' + r.annee) +
        (pc.factures + pc.avoirs ? (pc.parties > 1 ? Array.from({ length: pc.parties }, (x, k) => liasse(null, 'Factures ' + r.annee + ' (PDF, ' + (k + 1) + ' sur ' + pc.parties + ')', k + 1)).join('') : liasse(null, 'Factures ' + r.annee + ' (PDF)')) : '') + '</div>' +
      '<p class="petit">' + (pc.factures + pc.avoirs ? esc(nb(pc.factures, 'facture émise', 'factures émises') + (pc.avoirs ? ' et ' + nb(pc.avoirs, 'avoir', 'avoirs') : '') + ' en ' + r.annee) + ' : une par commande payée, numérotées à la suite, à télécharger en un seul PDF pour ton comptable. Chaque client retrouve la sienne sur la page de suivi de sa commande.' : 'Chaque commande payée reçoit sa facture, numérotée à la suite ; chaque remboursement, son avoir.') +
        ((pc.manque || []).length ? ' <strong>Aucune facture ne s\'émet tant qu\'il manque ' + esc(pc.manque.join(', ')) + '</strong> : <a class="lien" href="#/reglages">complète ton identité de vendeur</a>.' : '') + '</p>' +
      (r.a_verifier ? '<p class="petit">' + r.a_verifier + ' ligne' + (r.a_verifier > 1 ? 's sont' : ' est') + ' à vérifier : la colonne « À vérifier » du fichier dit pourquoi.</p>' : '') +
      '<p class="petit doux">Des fichiers à ouvrir dans un tableur, à garder 10 ans avec tes pièces. Ce que le Comptoir ne connaît pas (la pub, un abonnement, une vente ou un achat faits ailleurs) est à ajouter. Ce n\'est pas un conseil comptable : fais-les relire par ton comptable.</p>';
  }
  // Le graphique : une colonne par jour, les coûts en gris à la base, la marge en vert au sommet (leur somme, les ventes)
  function dessinerSerie(z, serie) {
    if (!z) return;
    const L = Math.max(280, z.clientWidth || 640), H = 220, g = { haut: 18, bas: 26, gauche: 46, droite: 8 };
    const max = Math.max(1, ...serie.map((j) => j.ca));
    // des graduations rondes : 3 ou 4 lignes
    const brut = max / 3, p10 = Math.pow(10, Math.floor(Math.log10(brut))), pas = [1, 2, 2.5, 5, 10].map((k) => k * p10).find((k) => k >= brut) || brut;
    const haut = Math.ceil(max / pas) * pas, hp = H - g.haut - g.bas, lp = L - g.gauche - g.droite;
    const y = (v) => g.haut + hp - (v / haut) * hp, pasX = lp / serie.length, larg = Math.max(3, Math.min(24, pasX - (pasX > 12 ? 6 : 2)));
    const iMax = serie.reduce((m, j, k) => (j.ca > serie[m].ca ? k : m), 0);
    // un sommet arrondi (4 px), une base carrée
    const colonne = (x, y0, y1, arrondi) => { const r = arrondi ? Math.min(4, larg / 2, Math.max(0, y0 - y1)) : 0; return 'M' + x + ' ' + y0 + 'V' + (y1 + r) + (r ? 'Q' + x + ' ' + y1 + ' ' + (x + r) + ' ' + y1 : '') + 'H' + (x + larg - r) + (r ? 'Q' + (x + larg) + ' ' + y1 + ' ' + (x + larg) + ' ' + (y1 + r) : '') + 'V' + y0 + 'Z'; };
    let s = '<svg viewBox="0 0 ' + L + ' ' + H + '" width="' + L + '" height="' + H + '" role="img" aria-label="Ventes et marge sur la période. Les chiffres sont dans le tableau sous le graphique.">';
    for (let v = 0; v <= haut + 0.001; v += pas) s += '<line class="pi-grille" x1="' + g.gauche + '" x2="' + (L - g.droite) + '" y1="' + y(v) + '" y2="' + y(v) + '"/><text class="pi-axe" x="' + (g.gauche - 8) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + esc(eur0(v)) + '</text>';
    const etiquettes = serie.length <= 8 ? serie.map((_, k) => k) : [0, Math.floor((serie.length - 1) / 2), serie.length - 1];
    serie.forEach((j, k) => {
      const x = g.gauche + k * pasX + (pasX - larg) / 2, base = y(0);
      const margePos = Math.max(0, Math.min(j.marge, j.ca)), couts = j.ca - margePos;
      const yC = y(couts), yM = y(j.ca), ecart = margePos > 0 && couts > 0 && base - yC > 3 ? 2 : 0;
      s += '<g class="pi-colonne" data-k="' + k + '" tabindex="0" role="img" aria-label="' + esc(j.nom + ' : ' + eur(j.ca) + ' de ventes, ' + eur(j.marge) + ' de marge, ' + j.commandes + ' commande' + (j.commandes > 1 ? 's' : '')) + '">' +
        '<rect class="pi-cible" x="' + (g.gauche + k * pasX) + '" y="' + g.haut + '" width="' + pasX + '" height="' + hp + '"/>' +
        (couts > 0 ? '<path class="pi-couts" d="' + colonne(x, base, yC, margePos <= 0) + '"/>' : '') +
        (margePos > 0 ? '<path class="pi-marge" d="' + colonne(x, yC - ecart, Math.min(yM, yC - ecart), true) + '"/>' : '') + '</g>';
      if (etiquettes.indexOf(k) >= 0) s += '<text class="pi-axe" x="' + (g.gauche + k * pasX + pasX / 2) + '" y="' + (H - 8) + '" text-anchor="' + (k === 0 && serie.length > 8 ? 'start' : k === serie.length - 1 && serie.length > 8 ? 'end' : 'middle') + '">' + esc(j.court) + '</text>';
    });
    // une seule valeur écrite : le meilleur jour (les autres sont dans l'info-bulle et le tableau)
    if (serie[iMax].ca > 0) { const xm = g.gauche + iMax * pasX + pasX / 2; s += '<text class="pi-sommet" x="' + Math.max(g.gauche + 24, Math.min(L - g.droite - 24, xm)) + '" y="' + (y(serie[iMax].ca) - 6) + '" text-anchor="middle">' + esc(eur0(serie[iMax].ca)) + '</text>'; }
    z.innerHTML = s + '</svg><div class="pi-bulle" hidden></div>';
    z._serie = serie;
  }
  function bullePilotage(cible) {
    const z = $('#pi-graphe');
    if (!z) return;
    const bulle = $('.pi-bulle', z);
    $$('.pi-colonne.survol', z).forEach((x) => x.classList.remove('survol'));
    if (!cible) { bulle.hidden = true; return; }
    const j = (z._serie || [])[Number(cible.dataset.k)];
    if (!j) return;
    cible.classList.add('survol');
    bulle.textContent = '';
    const ligne = (valeur, nom, cle) => { const p = document.createElement('p'); if (cle) { const c = document.createElement('span'); c.className = 'pi-trait pi-trait-' + cle; p.appendChild(c); } const v = document.createElement('strong'); v.textContent = valeur; p.appendChild(v); p.appendChild(document.createTextNode(' ' + nom)); bulle.appendChild(p); };
    const tete = document.createElement('p'); tete.className = 'pi-bulle-tete'; tete.textContent = j.nom; bulle.appendChild(tete);
    ligne(eur(j.ca), 'de ventes · ' + j.commandes + ' commande' + (j.commandes > 1 ? 's' : ''));
    ligne(eur(j.marge), 'de marge', 'marge');
    ligne(eur(j.couts), 'de coûts', 'couts');
    if (j.pub) ligne(eur(j.pub), 'de pub');
    bulle.hidden = false;
    // à côté de la colonne (jamais dessus) : à droite s'il y a la place, sinon à gauche
    const r = cible.getBoundingClientRect(), rz = z.getBoundingClientRect(), lb = bulle.offsetWidth;
    const droite = r.right - rz.left + 8, gauche = r.left - rz.left - lb - 8;
    bulle.style.left = Math.max(0, Math.min(rz.width - lb, droite + lb <= rz.width ? droite : gauche)) + 'px';
    bulle.style.top = '8px';
  }

  /* ── les rétractations (« Renoncer au contrat ici ») ── */
  const CORRES = { email_different: 'À vérifier : ce n\'est pas l\'email de la commande', introuvable: 'À vérifier : commande introuvable dans cette boutique' };
  const jourLong = (d) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  function carteRetractation(r, dansBoutique) {
    const ouverte = r.statut === 'recue', reste = Math.ceil((Date.parse(r.rembourser_avant) - Date.now()) / 86400000);
    const etiquette = !ouverte ? 'Traitée' : reste > 0 ? 'Rembourser avant le ' + jourLong(r.rembourser_avant) : 'Délai de remboursement dépassé';
    const numeroOk = /^[A-Z]{3}-\d{4,6}$/.test(r.numero);
    return '<li class="retractation" data-retractation="' + r.id + '"><div class="retractation-tete"><strong class="mono">' + esc(r.numero) + '</strong><span>' + esc(r.nom) + '</span><span class="doux petit">' + (dansBoutique ? '' : esc(r.boutique) + ' · ') + 'reçue le ' + esc(quand(r.recue_le)) + '</span>' +
      '<span class="pill ' + (!ouverte ? 'gris' : reste <= 3 ? 'rouge' : 'jaune') + '">' + esc(etiquette) + '</span></div>' +
      (ouverte && CORRES[r.correspondance] ? '<div class="alerte jaune">' + esc(CORRES[r.correspondance]) + '</div>' : '') +
      (r.message ? '<p class="message-texte">' + esc(r.message) + '</p>' : '') +
      '<p class="petit doux">' + (r.accuse.envoye_le ? 'Accusé de réception envoyé le ' + esc(quand(r.accuse.envoye_le)) + ' à ' + esc(r.email) + '.' : '<span class="rouge-texte">L\'accusé de réception n\'est pas encore parti (' + esc(r.accuse.erreur || 'en cours') + ') : la tour réessaie toute seule, ou renvoie-le.</span>') + '</p>' +
      '<div class="retractation-actions"><a class="btn petit" href="mailto:' + esc(r.email) + '?subject=' + encodeURIComponent('Votre rétractation (commande ' + r.numero + ')') + '">Écrire au client</a>' +
      (r.commande_id ? '<button class="btn petit fantome" type="button" data-action="voir-commande" data-id="' + r.commande_id + '">Voir la commande</button>' : '') +
      '<button class="btn petit fantome" type="button" data-action="retractation-accuse" data-id="' + r.id + '">' + (r.accuse.envoye_le ? 'Renvoyer l\'accusé' : 'Envoyer l\'accusé') + '</button>' +
      (ouverte && r.correspondance !== 'commande' ? '<form class="rattacher" data-form="rattacher" data-id="' + r.id + '"><input name="numero" placeholder="N° de commande" value="' + esc(numeroOk ? r.numero : '') + '" aria-label="Numéro de la commande à rattacher"><button class="btn petit" type="submit">Rattacher</button></form>' : '') +
      '<button class="btn petit ' + (ouverte ? 'noir' : 'fantome') + '" type="button" data-action="retractation-statut" data-id="' + r.id + '" data-statut="' + (ouverte ? 'traitee' : 'recue') + '">' + (ouverte ? 'Marquer traitée' : 'Rouvrir') + '</button></div></li>';
  }
  function blocRetractations(liste, dansBoutique) {
    const ouvertes = (liste || []).filter((r) => r.statut === 'recue'), faites = (liste || []).filter((r) => r.statut !== 'recue');
    if (!ouvertes.length && !faites.length) return '';
    return '<section class="carte-blanche' + (ouvertes.length ? ' retractations-bloc' : '') + '"><div class="section-tete"><h2>Rétractations' + (ouvertes.length ? ' <span class="compte rouge">' + ouvertes.length + '</span>' : '') + '</h2>' +
      '<p class="doux">Les clients qui renoncent au contrat depuis le lien « Renoncer au contrat ici » de la boutique. Ils ont reçu leur accusé de réception : envoie-leur l\'adresse de retour et rembourse au plus tard 14 jours après la réception de la rétractation (tu peux attendre le produit ou la preuve de son envoi).</p></div>' +
      (ouvertes.length ? '<ul class="retractations">' + ouvertes.map((r) => carteRetractation(r, dansBoutique)).join('') + '</ul>' : '<p class="doux petit">Rien à traiter.</p>') +
      (faites.length ? '<details class="retractations-faites"><summary>Traitées (' + faites.length + ')</summary><ul class="retractations">' + faites.map((r) => carteRetractation(r, dansBoutique)).join('') + '</ul></details>' : '') + '</section>';
  }
  async function agirRetractation(id, corps, bouton) {
    if (bouton) bouton.disabled = true;
    try {
      const r = await agir('gerer_retractation', Object.assign({ retractation: id }, corps));
      const rate = !!corps.renvoyer && r.accuse !== 'envoyé';
      toast(corps.renvoyer ? (rate ? 'Accusé ' + (r.accuse || 'non parti') : 'Accusé de réception envoyé') : corps.rattacher ? 'Rétractation rattachée à ' + r.retractation.numero : corps.statut === 'traitee' ? 'Rétractation traitée' : 'Rétractation rouverte', rate ? 'ko' : 'ok');
      if (S.vue === 'commandes') await chargerCommandes(); else if (S.b && S.onglet === 'commandes') majPanneau();
      if (S.b && corps.statut) { S.b.retractations = Math.max(0, (S.b.retractations || 0) + (corps.statut === 'traitee' ? -1 : 1)); majOnglets(); }
      charger().then(majCoquille).catch(() => null);
    } catch (e) { toast(e.message, 'ko'); if (bouton) bouton.disabled = false; }
  }

  /* ── les messages des clients ── */
  /* ── Alma, le service client : les conversations, les faits de la commande, la réponse préparée, l'envoi ── */
  const SAV_STATUT = { nouveau: ['À traiter', 'bleu'], lu: ['Lu', 'gris'], repondu: ['Répondu', 'vert'], clos: ['Classé', 'gris'] };
  function ligneFil(f) {
    const st = SAV_STATUT[f.statut] || [f.statut, 'gris'], ouvert = S.filOuvert === f.id;
    return '<li class="fil ' + esc(f.statut) + (f.attend ? ' attend' : '') + (ouvert ? ' ouvert' : '') + '" data-fil="' + f.id + '">' +
      '<button type="button" class="fil-tete" data-action="fil-ouvrir" data-id="' + f.id + '" aria-expanded="' + ouvert + '">' +
      '<span class="fil-qui"><strong>' + esc(f.nom || f.email) + '</strong><span class="doux petit">' + esc(f.boutique) + (f.commande ? ' · ' + esc(f.commande) : '') + ' · ' + esc(quand(f.dernier_le)) + (f.nb > 1 ? ' · ' + f.nb + ' messages' : '') + '</span></span>' +
      '<span class="fil-pills">' + (f.urgence === 'haute' && f.attend ? '<span class="pill rouge">Urgent</span>' : '') + (f.categorie_nom ? '<span class="pill contour">' + esc(f.categorie_nom) + '</span>' : (f.attend ? '<span class="pill contour">Alma lit…</span>' : '')) +
      (f.par_alma ? '<span class="pill contour" title="Alma a répondu seule dans cette conversation">Alma a répondu</span>' : '') + '<span class="pill ' + st[1] + '">' + esc(f.attend && f.statut !== 'nouveau' ? 'À traiter' : st[0]) + '</span></span>' +
      '<span class="fil-resume">' + esc(f.resume || f.extrait) + '</span></button>' +
      (ouvert ? '<div class="fil-corps" id="fil-corps">' + (S.fil && S.fil.fil.id === f.id ? corpsFil(S.fil) : '<div class="chargement">Alma ouvre le dossier…</div>') + '</div>' : '') + '</li>';
  }
  function corpsFil(d) {
    const f = d.fil, s = d.sav, b = s.brouillon;
    let h = '<div class="fil-messages">' + d.messages.map((m) => '<div class="bulle ' + (m.sens === 'envoye' ? 'nous' : 'client') + '"><span class="doux petit">' + (m.sens === 'envoye' ? (m.par === 'alma' ? 'Alma (seule)' : 'Toi') : esc(f.nom || 'Client')) + ' · ' + esc(quand(m.created_at)) + (m.canal === 'email' && m.sens !== 'envoye' ? ' · par email' : '') + '</span><p>' + esc(m.texte) + '</p></div>').join('') + '</div>';
    // les faits qu'Alma a sous les yeux
    const cmds = d.faits.commandes || [];
    h += '<div class="fil-faits"><p class="surtitre">Les faits</p>' + (cmds.length ? cmds.map((c) => '<div class="fait"><strong>' + esc(c.numero) + '</strong> <span class="pill ' + (STATUT_CMD_CLASSE[c.statut] || 'gris') + '">' + esc(c.etat) + '</span>' + (c.test ? ' <span class="pill contour">test</span>' : '') + (c.en_retard ? ' <span class="pill rouge">en retard</span>' : '') +
      '<br><span class="petit">' + esc(c.articles.join(', ')) + ' · ' + esc(c.montant) + ' · passée ' + esc(c.passee_le) + '</span>' +
      (c.livraison_annoncee ? '<br><span class="petit doux">Livraison annoncée ' + esc(c.livraison_annoncee) + '</span>' : '') +
      (c.suivi ? '<br><span class="petit">Suivi ' + esc(c.suivi.transporteur || '') + ' ' + (c.suivi.lien ? '<a href="' + esc(c.suivi.lien) + '" target="_blank" rel="noopener">' + esc(c.suivi.numero) + '</a>' : esc(c.suivi.numero)) + '</span>' : '') +
      (c.retractation ? '<br><span class="petit rouge-texte">Rétractation reçue ' + esc(c.retractation.recue_le) + '</span>' : '') + '</div>').join('')
      : '<p class="petit doux">Aucune commande avec cet email dans cette boutique.</p>') +
      ((d.faits.autre_email || []).length ? '<p class="petit rouge-texte">La commande ' + esc(d.faits.autre_email.join(', ')) + ' existe, mais avec un autre email : Alma ne lui en dit rien.</p>' : '') +
      ((d.faits.introuvables || []).length ? '<p class="petit doux">Numéro cité introuvable : ' + esc(d.faits.introuvables.join(', ')) + '.</p>' : '') + '</div>';
    if (s.note_boite) h += '<p class="petit doux">' + esc(s.note_boite) + '</p>';
    if (f.statut === 'clos') return h + '<div class="message-actions"><button type="button" class="btn petit" data-action="fil-statut" data-id="' + f.id + '" data-statut="nouveau">Rouvrir</button></div>';
    // ce qu'Alma dit à Louis, puis la réponse à relire
    if (s.resume || s.raison_louis || (s.a_faire || []).length) h += '<div class="fil-note"><p class="surtitre">Alma</p>' + (s.resume ? '<p>' + esc(s.resume) + '</p>' : '') + (s.raison_louis ? '<p class="petit ' + ((s.controle || []).length ? 'rouge-texte' : 'doux') + '">' + esc(s.raison_louis) + '</p>' : '') +
      ((s.a_faire || []).length ? '<ul class="petit">' + s.a_faire.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</div>';
    if (s.erreur) h += '<p class="petit rouge-texte">' + esc(s.erreur) + '</p>';
    if (b) {
      h += '<form class="fil-reponse" data-form="sav-envoyer" data-fil="' + f.id + '"><label class="champ"><span>Objet</span><input name="sujet" maxlength="120" value="' + esc(b.sujet || '') + '"></label>' +
        '<label class="champ"><span>Réponse <em>relis, corrige, envoie</em></span><textarea name="texte" rows="9" maxlength="6000">' + esc(b.texte || '') + '</textarea></label>' +
        '<p class="petit doux">Signée « ' + esc(String(d.signature || '').trim()) + ' », envoyée par la boîte de la tour au nom de la boutique. La réponse du client reviendra ici.</p>' +
        '<div class="message-actions">' + (d.boite ? '<button type="submit" class="btn noir">Envoyer</button>' : '<button type="button" class="btn noir" data-action="fil-copier">Copier la réponse</button><a class="btn" data-action="fil-mailto" href="mailto:' + esc(f.email) + '">Ouvrir ma boîte mail</a>') +
        '<button type="button" class="btn fantome" data-action="fil-statut" data-id="' + f.id + '" data-statut="clos">Classer sans répondre</button></div>' +
        (d.boite ? '' : '<p class="petit rouge-texte">La boîte mail de la tour n\'est pas branchée : copie la réponse et envoie-la depuis ta boîte.</p>') + '</form>';
    } else if (f.attend) h += '<div class="vide"><span class="pulse" aria-hidden="true"></span><p>Alma prépare la réponse…</p></div>';
    h += '<form class="fil-consigne" data-form="sav-consigne" data-fil="' + f.id + '"><label class="champ"><span>Une consigne pour Alma <em>facultatif</em></span><input name="consigne" maxlength="400" placeholder="Ex. propose-lui un renvoi à nos frais, ou réponds plus court"></label><button type="submit" class="btn petit">' + (b ? 'Refaire la réponse' : 'Préparer une réponse') + '</button>' +
      (!b && !f.attend ? '<button type="button" class="btn fantome petit" data-action="fil-statut" data-id="' + f.id + '" data-statut="clos">Classer</button>' : '') + '</form>';
    return h;
  }
  function rendreFils() {
    const z = $('#messages');
    if (!z || !S.sav) return;
    const d = S.sav;
    const tete = '<label class="interrupteur sav-auto"><input type="checkbox" data-sav-auto' + (d.auto ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Alma répond seule aux questions simples <span class="doux">(où est ma commande, question avant achat), quand tout est vérifié. Le reste t\'attend toujours.</span></span></label>' +
      '<label class="interrupteur sav-auto"><input type="checkbox" data-sav-prevenir' + (d.prevenir !== false ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Me prévenir par email quand un client attend <span class="doux">avec son message et la réponse préparée. Douze emails par jour au plus.</span></span></label>' +
      (d.boite ? '' : '<p class="petit rouge-texte">La boîte mail de la tour n\'est pas branchée (HQ_MAIL_USER et HQ_MAIL_PASS dans Vercel) : Alma prépare les réponses, tu les envoies depuis ta boîte.</p>');
    if (!d.fils.length) { z.innerHTML = tete + '<div class="vide"><p>Aucun message pour l\'instant. Ce que tes clients écrivent depuis la page Contact de tes boutiques, ou en répondant à tes emails, arrive ici.</p></div>'; return; }
    z.innerHTML = tete + '<ul class="fils">' + d.fils.map(ligneFil).join('') + '</ul>';
  }
  async function chargerMessages(silence) {
    const z = $('#messages');
    try {
      S.sav = await lire('messages');
      if (S.vue === 'messages' && !(S.saleFil && silence)) rendreFils();
      // Alma trie au passage régulier (5 minutes) : tant qu'une conversation attend son tri, on regarde de nouveau
      clearTimeout(S.veilleSav);
      if (S.vue === 'messages' && S.sav.fils.some((f) => f.attend && !f.categorie)) S.veilleSav = setTimeout(() => chargerMessages(true), 20000);
    } catch (e) { if (z && !silence) z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }
  async function ouvrirFil(id) {
    if (S.filOuvert === id) { S.filOuvert = null; S.fil = null; S.saleFil = false; rendreFils(); return; }
    S.filOuvert = id; S.fil = null; S.saleFil = false; rendreFils();
    try {
      let d = await lire('fil', { id });
      // pas encore triée : Alma s'y met tout de suite (sans attendre le passage régulier)
      if (d.fil.attend && !d.sav.brouillon && !d.sav.categorie && S.d.moi.claude) { S.fil = d; rendreFils(); d = await agir('sav_preparer', { fil: id }); }
      if (S.filOuvert !== id) return;
      S.fil = d; majFil(d.fil); rendreFils();
    } catch (e) { if (S.filOuvert === id) { const z = $('#fil-corps'); if (z) z.innerHTML = '<p class="petit rouge-texte">' + esc(e.message) + '</p>'; } }
  }
  function majFil(f) { if (S.sav) { const i = S.sav.fils.findIndex((x) => x.id === f.id); if (i >= 0) S.sav.fils[i] = f; } }

  /* ── les réglages du compte : le vendeur, Stripe, l'équipe ── */
  // « Prêt à vendre ? » : ce qui est branché et ce qui manque, lu à l'instant, avec le chemin pour le régler
  function blocPret() {
    const pr = S.d.pret;
    if (!pr) return '';
    const ligne = (x) => '<li class="' + (x.fait ? 'ok' : x.groupe === 'vendre' ? 'panne' : 'info') + '"><span class="sante-etat">' + (x.fait ? 'Fait' : x.groupe === 'vendre' ? 'À faire' : 'Conseillé') + '</span><span class="sante-texte"><strong>' + esc(x.titre) + '</strong><span class="doux petit">' + esc(x.detail) + '</span>' +
      (!x.fait && x.ou ? '<span><button type="button" class="lien" data-action="pret-aller" data-vue="' + esc(x.ou.vue) + '"' + (x.ou.ancre ? ' data-ancre="' + esc(x.ou.ancre) + '"' : '') + (x.ou.id ? ' data-id="' + esc(x.ou.id) + '"' : '') + (x.ou.onglet ? ' data-onglet="' + esc(x.ou.onglet) + '"' : '') + '>' + (x.ou.vue === 'reglages' ? 'Régler ici' : x.ou.vue === 'boutique' ? 'Ouvrir la boutique' : 'Voir') + '</button></span>' : '') + '</span></li>';
    const vendre = pr.points.filter((x) => x.groupe === 'vendre'), equipe = pr.points.filter((x) => x.groupe === 'equipe');
    const tete = pr.pret ? (pr.en_vente ? ['vert', 'Tout est branché, tu vends'] : ['vert', 'Tout est branché']) : ['rouge', pr.reste > 1 ? pr.reste + ' points à régler' : 'Un point à régler'];
    return '<section class="carte-blanche" id="rg-pret"><div class="pi-titre"><h2>Prêt à vendre ?</h2><span class="pill ' + tete[0] + '">' + esc(tete[1]) + '</span></div>' +
      '<p class="petit">' + (pr.pret ? (pr.en_vente ? 'Tout ce qu\'il faut pour vendre est en place, et ' + (pr.en_vente > 1 ? pr.en_vente + ' boutiques vendent' : 'une boutique vend') + '.' : pr.en_ligne ? 'Tout ce qu\'il faut pour vendre est en place. Il reste à ouvrir les ventes, dans l\'onglet Vente de la boutique.' : 'Tout ce qu\'il faut pour vendre est en place. Il reste à mettre une boutique en ligne, puis à ouvrir ses ventes.')
        : 'Avant d\'ouvrir les ventes, il reste ' + (pr.reste > 1 ? pr.reste + ' points' : 'un point') + ' à régler. Chaque état est lu à l\'instant : recharge la page après un changement.') + (pr.essai ? ' <strong>La clé Stripe est une clé d\'essai</strong> : pour l\'instant, aucun paiement n\'est réel.' : '') + '</p>' +
      '<h3 class="titre-bloc">Pour vendre</h3><ul class="sante-points">' + vendre.map(ligne).join('') + '</ul>' +
      '<h3 class="titre-bloc">Pour que l\'équipe travaille</h3><ul class="sante-points">' + equipe.map(ligne).join('') + '</ul></section>';
  }
  function vueReglages() {
    const v = S.d.vendeur || {}, st = S.d.stripe, m = S.d.moi;
    const champ = (n, label, val, attrs) => '<label class="champ"><span>' + label + '</span><input name="' + n + '" value="' + esc(val || '') + '"' + (attrs || '') + '></label>';
    return '<div class="page reglages"><div class="page-tete"><h1>Réglages</h1><p class="doux">Ce qui vaut pour toutes tes boutiques.</p></div>' + blocPret() +
      '<section class="carte-blanche" id="rg-vendeur"><div class="section-tete"><h2>Le vendeur</h2><p class="doux">Il apparaît dans les mentions légales, les CGV et le formulaire de rétractation de chaque boutique.' + (v.source === 'tour' ? ' Repris de l\'identité de la tour : vérifie l\'adresse et le SIRET, puis enregistre.' : '') + '</p></div>' +
      (S.d.vendeur_manque.length ? '<div class="alerte jaune">Il manque ' + esc(S.d.vendeur_manque.join(', ')) + '.</div>' : '') +
      '<form data-form="vendeur" class="formulaire"><div class="grille-2">' + champ('prenom', 'Prénom', v.prenom, ' autocomplete="given-name"') + champ('nom', 'Nom', v.nom, ' autocomplete="family-name"') + '</div>' +
      '<div class="grille-2"><label class="champ"><span>Forme</span><select name="forme"><option value="Entreprise individuelle (micro-entreprise)"' + (!/soci|sas|sarl|eurl/i.test(v.forme || '') ? ' selected' : '') + '>Entreprise individuelle (micro)</option><option value="Société"' + (/soci|sas|sarl|eurl/i.test(v.forme || '') ? ' selected' : '') + '>Société</option></select></label>' + champ('entreprise', 'Nom commercial ou société', v.entreprise) + '</div>' +
      champ('adresse', 'Adresse', v.adresse, ' autocomplete="street-address"') + '<div class="grille-3">' + champ('cp', 'Code postal', v.cp, ' autocomplete="postal-code"') + champ('ville', 'Ville', v.ville, ' autocomplete="address-level2"') + champ('pays', 'Pays', v.pays || 'France') + '</div>' +
      '<div class="grille-3">' + champ('siret', 'SIRET', v.siret, ' inputmode="numeric" maxlength="17"') + champ('email', 'Email de contact', v.email, ' type="email"') + champ('telephone', 'Téléphone', v.telephone, ' type="tel"') + '</div>' +
      '<label class="champ"><span>TVA</span><select name="tva"><option value="franchise"' + (v.tva !== 'assujetti' ? ' selected' : '') + '>Franchise en base (TVA non applicable)</option><option value="assujetti"' + (v.tva === 'assujetti' ? ' selected' : '') + '>Assujetti à la TVA (prix TTC)</option></select></label>' +
      '<button class="btn noir" type="submit">Enregistrer le vendeur</button></form></section>' +
      '<section class="carte-blanche" id="rg-stripe"><div class="section-tete"><h2>Le paiement (Stripe)</h2><p class="doux">' + (st.branche ? 'Branché : ' + (st.source === 'tour' ? 'la clé Stripe de la tour' : 'ta clé') + ', mode ' + (st.mode === 'test' ? 'test' : 'réel') + ', se termine par ' + esc(st.fin) + '.' : 'Pas encore branché.') + '</p></div>' +
      '<p class="petit doux">Conseil : un compte Stripe à part pour tes boutiques (dans Stripe, « Nouveau compte », même entreprise) garde tes ventes e-commerce séparées de Studio Novalem. Colle sa clé secrète (sk_…) ou une clé limitée (rk_…, droit « Checkout Sessions : écriture »). Une clé de test (sk_test_…) permet d\'essayer un achat sans être débité.</p>' +
      '<form data-form="stripe" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé Stripe</span><input name="cle" type="password" autocomplete="off" placeholder="sk_live_… ou rk_live_…"></label><button class="btn noir" type="submit">Brancher</button>' + (st.branche && st.source === 'compte' ? '<button class="btn fantome" type="button" data-action="stripe-retirer">Retirer ma clé</button>' : '') + '</form></section>' +
      '<section class="carte-blanche" id="rg-ia"><div class="section-tete"><h2>L\'équipe IA</h2><p class="doux">Elle travaille sur ta clé Claude' + (m.claude_etat === 'ok' ? ' (branchée)' : m.claude_etat === 'refusee' ? ' (refusée par Claude : recolle-la ci-dessous)' : m.claude_etat === 'credit' ? ' (plus de crédit sur ton compte Claude)' : ' (pas branchée : colle-la ci-dessous)') + (m.fal ? ', et sur ta clé fal pour les logos et les photos.' : '. Sans clé fal, pas de symbole de logo ni de photo d\'ambiance.') + ' ' + coutsIa() + '</p></div>' +
      '<form data-form="tb-cle-claude" class="formulaire ligne-form"><label class="champ"><span>Clé Claude' + (m.claude_etat === 'ok' ? ' <em class="doux">branchée' + (m.claude_fin ? ', se termine par ' + esc(m.claude_fin) : '') + '</em>' : m.claude_etat === 'refusee' ? ' <em class="rouge-texte">refusée par Claude : à recoller</em>' : m.claude_etat === 'credit' ? ' <em class="rouge-texte">plus de crédit</em>' : ' <em class="rouge-texte">pas branchée</em>') + '</span><input name="cle" type="password" autocomplete="off" placeholder="sk-ant-…" required><small>Sur platform.claude.com, « API keys », « Create key ». La même clé sert au studio vidéo.</small></label><button class="btn noir" type="submit">' + (m.claude ? 'Remplacer' : 'Brancher') + '</button></form>' +
      '<form data-form="budget" class="formulaire ligne-form"><label class="champ"><span>Budget IA du jour</span><div class="avec-unite"><input name="budget_jour" type="number" min="0.05" max="' + esc(m.budget_max || 200) + '" step="0.5" value="' + esc(m.budget_jour) + '"><span>$</span></div><small>Dépensé aujourd\'hui : ' + usd(m.depense_jour || 0) + '. Partagé avec le studio vidéo.</small></label><button class="btn noir" type="submit">Enregistrer</button></form></section>' +
      '<section class="carte-blanche" id="rg-videos"><div class="section-tete"><h2>Les pubs vidéo</h2><p class="doux">Kenza écrit trois pubs par boutique et fait le devis (environ 2 à 4 $). ' + (m.usine ? '' : 'L\'usine de montage n\'est pas branchée : les vidéos ne pourront pas être montées. ') + '</p></div>' +
      '<label class="interrupteur"><input type="checkbox" data-videos-auto' + (m.videos_auto ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Préparer les pubs vidéo sans attendre mon accord (voix et musique, dans le budget du jour)</span></label></section>' +
      '<section class="carte-blanche" id="rg-cj"><div class="section-tete"><h2>Les fournisseurs (CJ Dropshipping)</h2><p class="doux">' + (m.cj ? 'Branché, clé se terminant par ' + esc(m.cj_fin || '') + ' : Sami et Inès voient les vrais prix CJ et les vrais frais de port vers la France, entrepôt par entrepôt.' : 'Branche ta clé CJ (gratuite) : Sami et Inès comparent alors avec les vrais prix et le vrai port vers la France, au lieu des prix lus sur le web.') + '</p></div>' +
      '<p class="petit doux">Dans ton compte CJ : « Apps », « Install App », installe « API » ; puis sur <a href="https://www.cjdropshipping.com/my.html#/authorize/API" target="_blank" rel="noopener">la page API</a>, « Add API » (type « API Key ») et copie la clé de la colonne « API Key &amp; MCP Token ». Le Comptoir ne paie une commande chez CJ que sur ton clic, le montant sous les yeux, ou en mode automatique si tu l\'allumes toi-même, sous tes plafonds.</p>' +
      '<form data-form="cj" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé API CJ</span><input name="cle" type="password" autocomplete="off" placeholder="CJ…@api@…"></label><button class="btn noir" type="submit">Brancher</button>' + (m.cj ? '<button class="btn fantome" type="button" data-action="cj-retirer">Retirer</button>' : '') + '</form></section>' +
      '<section class="carte-blanche" id="rg-pouls"><div class="section-tete"><h2>Le pouls des 30 derniers jours (ScrapeCreators)</h2><p class="doux">' + (m.pouls ? 'Branché, clé se terminant par ' + esc(m.pouls_fin || '') + ' : Inès part des vidéos TikTok du mois, et la tour mesure chaque produit (vidéos et vues TikTok, pubs Meta actives en France, ventes TikTok Shop). Demande, tendance et concurrence sont alors calculées, plus estimées.' : 'Branche ta clé : Inès part alors de ce qui circule vraiment depuis un mois, et la tour mesure chaque produit (vidéos et vues TikTok, pubs Meta actives en France et celles qui tiennent depuis plus d\'un mois, ventes TikTok Shop) au lieu de croire les articles.') + '</p></div>' +
      '<p class="petit doux">Sur scrapecreators.com : crée un compte (100 crédits offerts, sans carte), ouvre ton tableau de bord et copie ta clé API. Un radar complet consomme une quarantaine de crédits (10 $ les 5 000). La tour ne publie rien chez eux : elle lit des données publiques.</p>' +
      '<form data-form="pouls" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé API ScrapeCreators</span><input name="cle" type="password" autocomplete="off" placeholder="Clé API ScrapeCreators"></label><button class="btn noir" type="submit">Brancher</button>' + (m.pouls ? '<button class="btn fantome" type="button" data-action="pouls-retirer">Retirer</button>' : '') + '</form></section>' +
      '<section class="carte-blanche" id="rg-reseaux"><div class="section-tete"><h2>Les réseaux sociaux</h2><p class="doux">Yann publie les pubs de tes boutiques sur TikTok, Instagram, YouTube et Facebook par un service qui relie tes comptes : la tour ne voit jamais leurs mots de passe. Un seul des deux services suffit ; chaque boutique publie par l\'un ou l\'autre (son onglet Réseaux).</p></div>' +
      '<div class="rg-service"><h3 class="rg-nom">WoopSocial<span class="pill ' + (m.woopsocial ? 'vert' : 'contour') + '">' + (m.woopsocial ? 'Branché' : 'Pas branché') + '</span></h3>' +
      '<p class="petit doux">' + (m.woopsocial ? 'Clé se terminant par ' + esc(m.woopsocial_fin || '') + '. Les comptes se relient dans l\'onglet Réseaux de chaque boutique, un clic par réseau.' : 'Son offre gratuite relie 2 comptes, sans plafond de publications par mois (leur page de prix, décembre 2026).') + '</p>' +
      (m.woopsocial ? '' : PAS_WOOP) +
      '<form data-form="woopsocial" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé API WoopSocial</span><input name="cle" type="password" autocomplete="off" placeholder="Clé API WoopSocial"></label><button class="btn noir" type="submit">' + (m.woopsocial ? 'Remplacer' : 'Brancher') + '</button>' + (m.woopsocial ? '<button class="btn fantome" type="button" data-action="woopsocial-retirer">Retirer</button>' : '') + '</form></div>' +
      '<div class="rg-service"><h3 class="rg-nom">upload-post<span class="pill ' + (m.uploadpost ? 'vert' : 'contour') + '">' + (m.uploadpost ? 'Branché' : 'Pas branché') + '</span></h3>' +
      '<p class="petit doux">' + (m.uploadpost ? 'Clé se terminant par ' + esc(m.uploadpost_fin || '') + ' (la même que celle du studio vidéo). ' : 'Sur upload-post.com : crée un compte, ouvre « API Keys », copie ta clé et colle-la ici (c\'est la même clé que celle du studio vidéo). ') + 'Son offre gratuite : 10 envois par mois, sans TikTok (leur page de prix, décembre 2026) ; un envoi du Comptoir = une pub sur tous tes réseaux à la fois.</p>' +
      '<form data-form="uploadpost" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé upload-post</span><input name="cle" type="password" autocomplete="off" placeholder="Clé API upload-post"></label><button class="btn noir" type="submit">' + (m.uploadpost ? 'Remplacer' : 'Brancher') + '</button>' + (m.uploadpost ? '<button class="btn fantome" type="button" data-action="uploadpost-retirer">Retirer</button>' : '') + '</form></div></section>' +
      '<section class="carte-blanche" id="rg-boutiques"><div class="section-tete"><h2>Les boutiques en ligne</h2><p class="doux">Elles vivent sur ' + esc(S.d.hote || 'un projet Vercel public à part (créé à la première mise en ligne)') + ', une adresse par boutique (/b/nom/). Un domaine à toi se branche dans Vercel sur ce projet.</p></div></section></div>';
  }
  async function enregistrerVendeur(f) {
    const v = {}; ['prenom', 'nom', 'forme', 'entreprise', 'adresse', 'cp', 'ville', 'pays', 'siret', 'email', 'telephone', 'tva'].forEach((k) => { v[k] = f[k].value.trim(); });
    try { const r = await agir('vendeur', { vendeur: v }); S.d.vendeur = r.vendeur; S.d.vendeur_manque = r.vendeur_manque; toast('Vendeur enregistré', 'ok'); majCoquille(); rendreVue(); }
    catch (e) { toast(e.message, 'ko'); }
  }

  /* ══ la nouvelle organisation : l'accueil (tableau de bord), le catalogue, les sites ══ */
  const IC = (d) => '<svg class="ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const ICONES = {
    accueil: '<path d="M4 11.5 12 5l8 6.5"/><path d="M6 10.5V19h12v-8.5"/><path d="M10 19v-5h4v5"/>',
    catalogue: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    sites: '<path d="M4 9.5 5.5 5h13L20 9.5"/><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V19h13v-6.5"/><path d="M10 19v-4h4v4"/>',
    radar: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.5"/><path d="M12 12 17.6 6.4"/>',
    commandes: '<path d="M6 4h12v16l-3-1.8-3 1.8-3-1.8L6 20z"/><path d="M9 9h6M9 13h6"/>',
    messages: '<path d="M5 6h14v10h-9l-4 3.5V16H5z"/>',
    chiffres: '<path d="M5 5v14h14"/><path d="m8.5 15.5 3.2-4 2.8 2.3 4-5.8"/>',
    reglages: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6"/>',
    lune: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
    soleil: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
    sortir: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>',
    chercher: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    dehors: '<path d="M14 5h5v5"/><path d="M19 5l-8 8"/><path d="M18 14v4a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h4"/>',
    signet: '<path d="M7 4h10v16l-5-3.5L7 20z"/>',
    fermer: '<path d="M6 6l12 12M18 6 6 18"/>',
    droite: '<path d="m9 6 6 6-6 6"/>', gauche: '<path d="m15 6-6 6 6 6"/>',
    coche: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    carte: '<rect x="3.5" y="6" width="17" height="12" rx="2"/><path d="M3.5 10h17"/>',
    camion: '<path d="M3.5 7h10v9h-10z"/><path d="M13.5 10h4l3 3v3h-7"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    boite: '<path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5z"/><path d="m4 8.5 8 4.5 8-4.5M12 13v7"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    filtres: '<path d="M5 7h14M8 12h8M10.5 17h3"/>',
    video: '<rect x="4" y="6" width="11" height="12" rx="2"/><path d="m15 10.5 5-3v9l-5-3"/>',
    tour: '<path d="M8 20V6l4-2 4 2v14"/><path d="M5 20h14"/><path d="M11 9h2M11 12.5h2M11 16h2"/>'
  };
  const ic = (n) => IC(ICONES[n] || '');
  const nombre = (n) => new Intl.NumberFormat('fr-FR').format(Math.round(Number(n) || 0)).replace(/\u202f/g, ' ');
  const prixCourt = (x) => { const n = Number(x) || 0; return (Math.abs(n) >= 100 && Number.isInteger(n) ? nombre(n) + ' €' : eur(n)); };
  function ilya(d) {
    const s = Math.max(0, (Date.now() - Date.parse(d)) / 1000);
    if (s < 90) return 'à l\'instant';
    if (s < 3600) return 'il y a ' + Math.round(s / 60) + ' min';
    if (s < 86400) return 'il y a ' + Math.round(s / 3600) + ' h';
    if (s < 86400 * 14) return 'il y a ' + Math.round(s / 86400) + ' j';
    return 'le ' + jour(d);
  }
  const themeNuit = () => document.documentElement.getAttribute('data-theme') === 'nuit';
  function changerTheme() {
    const nuit = !themeNuit();
    document.documentElement.setAttribute('data-theme', nuit ? 'nuit' : 'jour');
    try { localStorage.setItem('tour_theme', nuit ? 'nuit' : 'jour'); } catch (e) { /* stockage indisponible */ }
    const m = $('meta[name="theme-color"]'); if (m) m.setAttribute('content', nuit ? '#0A1226' : '#F2F4F8');
    const b = $('[data-action="theme"]'); if (b) { b.innerHTML = ic(nuit ? 'soleil' : 'lune'); b.title = nuit ? 'Passer au jour' : 'Passer à la nuit'; b.setAttribute('aria-label', b.title); }
    if (S.vue === 'accueil' && S.tb) rendreTableau();
    if (S.vue === 'pilotage' && S.pi) rendrePilotage();
  }
  // l'état de la chaîne, dans le rail : elle tourne, un service est en panne, elle est arrêtée
  function poulsHtml() {
    const b = S.d && S.d.chaine;
    if (!b || !b.connu) return '<span class="pouls-point gris" aria-hidden="true"></span><span class="pouls-texte"><strong>La chaîne</strong><small>pas encore de passage</small></span>';
    const etat = b.arretee ? 'rouge' : b.en_panne ? 'jaune' : 'vert';
    const titre = b.arretee ? 'La chaîne est arrêtée' : b.en_panne ? (b.en_panne > 1 ? b.en_panne + ' services en panne' : 'Un service en panne') : 'La chaîne tourne';
    return '<span class="pouls-point ' + etat + '" aria-hidden="true"></span><span class="pouls-texte"><strong>' + titre + '</strong><small>' + (b.age_min < 1 ? 'à l\'instant' : 'il y a ' + b.age_min + ' min') + ', ' + b.services + ' services</small></span>';
  }
  const TITRES = { accueil: ['Accueil', ''], catalogue: ['Catalogue', 'Les produits que tu peux vendre'], sites: ['Sites', 'Tes boutiques en ligne'], radar: ['Tendances', 'Inès, Jade et Oscar cherchent tes prochains produits'], commandes: ['Commandes', ''], messages: ['Service client', ''], pilotage: ['Chiffres', ''], reglages: ['Réglages', ''], boutiques: ['Sites', ''] };
  function majTitre() {
    const z = $('#barre-titre');
    if (!z) return;
    if (S.vue === 'boutiques') { z.innerHTML = '<a href="#/sites">Sites</a>' + ic('droite') + '<strong class="ellipse">' + esc(S.sel === 'nouvelle' ? 'Nouveau site' : ((S.b && (S.b.nom || 'Nouveau site')) || '…')) + '</strong>'; return; }
    const t = TITRES[S.vue] || ['', ''];
    z.innerHTML = '<strong>' + t[0] + '</strong>' + (t[1] ? '<span class="doux barre-sous">' + t[1] + '</span>' : '');
  }
  function fermerMenu() { const c = $('.coque'); if (c) c.classList.remove('menu-ouvert'); }

  /* ── l'accueil ── */
  const DEMARRAGE = {
    ia: ['Brancher l\'IA de l\'équipe', 'Clé Claude'], fournisseur: ['Brancher le fournisseur', 'CJ Dropshipping, gratuit'], produit: ['Choisir un premier produit', 'Dans le catalogue'],
    vendre: ['De quoi encaisser', 'Ton identité et Stripe'], ouvrir: ['Ouvrir les ventes', 'Quand le site te va']
  };
  function vueAccueil() {
    S.tbVu = false;
    return '<div class="tb" id="tb"><div class="tb-attente" aria-busy="true"><div class="s-hero"><div class="squelette s-titre"></div><div class="squelette s-reglette"></div><div class="s-cartes"><div class="squelette"></div><div class="squelette"></div><div class="squelette"></div></div></div><div class="squelette s-bloc"></div><div class="squelette s-bloc"></div></div></div>';
  }
  async function chargerTableau() {
    try { const t = await lire('tableau'); S.tb = t; if (S.vue === 'accueil') rendreTableau(); }
    catch (e) { const z = $('#tb'); if (z && S.vue === 'accueil') z.innerHTML = '<div class="vide"><p>' + esc(e.message) + '</p><button class="btn" data-action="tb-recharger">Réessayer</button></div>'; }
  }
  // les clics exacts, relus dans la documentation de chaque service (CJ : « How to Get API Key » ; Claude : « Get your API key »)
  const PAS_CJ = '<ol class="pas"><li>Crée ton compte sur <a href="https://cjdropshipping.com/" target="_blank" rel="noopener">cjdropshipping.com</a> (gratuit, sans abonnement).</li>' +
    '<li>Dans ton compte, menu de gauche : « Apps », puis « Install App ». Dans la catégorie « Others », installe « API ».</li>' +
    '<li>Ouvre <a href="https://www.cjdropshipping.com/my.html#/authorize/API" target="_blank" rel="noopener">la page API de ton compte</a>, clique « Add API », donne un nom, choisis le type « API Key », puis « Confirm ».</li>' +
    '<li>Sur la ligne créée, clique l\'icône « Copy » de la colonne « API Key &amp; MCP Token », et colle la clé ici.</li></ol>';
  const PAS_WOOP = '<ol class="pas"><li>Crée ton compte sur <a href="https://woopsocial.com/" target="_blank" rel="noopener">woopsocial.com</a> (l\'offre gratuite suffit).</li>' +
    '<li>Ouvre <a href="https://app.woopsocial.com/api-access" target="_blank" rel="noopener">la page « API access » de ton compte</a>, crée une clé et copie-la.</li>' +
    '<li>Colle-la ci-dessous, puis « Brancher ».</li>' +
    '<li>Ouvre ensuite l\'onglet Réseaux de ta boutique : un bouton « Relier » par compte (TikTok, Instagram, YouTube, Facebook).</li></ol>';
  const PAS_CLAUDE = '<ol class="pas"><li>Ouvre <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">la page des clés de la Console Claude</a> (« Settings », puis « API keys »).</li>' +
    '<li>Clique « Create key », donne-lui un nom, puis copie la clé tout de suite : elle ne s\'affiche qu\'une fois.</li><li>Colle-la ici.</li></ol>';
  function panneauDemarrage(e) {
    const m = S.d.moi;
    if (e.id === 'ia') {
      return (e.etat === 'refusee' || e.etat === 'credit' ? '<div class="alerte rouge">' + esc(e.detail) + '</div>' : '') +
        '<p>Tes agents écrivent, analysent et répondent avec Claude, sur ta propre clé. Sans elle, rien ne se fabrique : ni proposition de produit, ni site, ni réponse à un client.</p>' +
        PAS_CLAUDE +
        '<form data-form="tb-cle-claude" class="cle-form"><label class="champ"><span class="sr">Clé Claude</span><input name="cle" type="password" autocomplete="off" placeholder="sk-ant-…" required></label><button class="btn noir" type="submit">Brancher</button></form>' +
        '<p class="petit doux">La clé est essayée, puis rangée chiffrée. Claude facture à l\'usage, sur du crédit que tu charges dans sa Console (« Billing ») : ici, tu fixes un plafond par jour dans Réglages (aujourd\'hui : ' + usd(m.budget_jour) + ').</p>';
    }
    if (e.id === 'fournisseur') {
      return '<p>Le catalogue, les vrais prix, les commandes et le suivi des colis passent par CJ Dropshipping : c\'est lui qui stocke les produits et les envoie à tes clients. Le compte est gratuit : tu ne paies que les produits commandés et leur port, au moment où un client a déjà payé.</p>' + PAS_CJ +
        '<form data-form="tb-cle-cj" class="cle-form"><label class="champ"><span class="sr">Clé API CJ</span><input name="cle" type="password" autocomplete="off" placeholder="CJ…@api@…" required></label><button class="btn noir" type="submit">Brancher</button></form>';
    }
    if (e.id === 'produit') {
      return '<p>Parcours le catalogue du fournisseur : chaque produit montre ses vraies photos, ce qu\'il te coûte rendu en France, le prix auquel le vendre et ce qu\'il te reste. Sur une fiche, « Créer le site » lance l\'équipe : la marque, le logo, les pages, les textes, les mentions légales.</p>' +
        '<p>Pas d\'idée de produit ? Inès cherche ce qui se vend en ce moment et t\'en propose, chacun avec sa niche, son coût, sa marge et son score.</p>' +
        '<div class="rangee"><a class="btn noir" href="#/catalogue">Ouvrir le catalogue</a><a class="btn" href="#/radar">Demander des idées à Inès</a><a class="btn fantome" href="#/nouvelle">J\'ai déjà un produit</a></div>';
    }
    if (e.id === 'vendre') {
      return '<p>Deux choses pour encaisser : ton identité de vendeur (elle signe les mentions légales, les CGV et les factures) et ta clé Stripe (le paiement par carte).</p>' +
        ((e.manque || []).length ? '<p class="petit">Il reste : ' + esc(e.manque.join(', ')) + '.</p>' : '') +
        '<div class="rangee"><a class="btn noir" href="#/reglages">Régler dans Réglages</a></div>';
    }
    const enLigne = (S.tb.sites || []).find((x) => x.statut === 'en_ligne');
    return '<p>Un site fini se publie tout seul, ventes fermées : tu peux le regarder, passer une commande d\'essai, corriger. Tu ouvres les ventes quand tout te va, dans l\'onglet « Vente » du site.</p>' +
      '<div class="rangee">' + (enLigne ? '<a class="btn noir" href="#/b/' + enLigne.id + '">Ouvrir ' + esc(enLigne.nom) + '</a>' : '<a class="btn noir" href="#/sites">Voir mes sites</a>') + '<a class="btn fantome" href="#/reglages">Prêt à vendre ?</a></div>';
  }
  function blocDemarrage() {
    const es = S.tb.demarrage.etapes, faites = es.filter((x) => x.fait).length;
    if (faites === es.length) return '';
    const premiere = es.find((x) => !x.fait);
    const ouverte = es.find((x) => x.id === S.tbEtape) || premiere;
    return '<section class="carte demarrage" id="demarrage" aria-labelledby="dm-titre"><div class="dm-liste"><div class="dm-tete"><h2 id="dm-titre">Pour démarrer</h2><span class="dm-compte">' + faites + ' / ' + es.length + '</span></div>' +
      '<ol>' +
      es.map((e, k) => '<li><button type="button" class="dm-etape' + (e.fait ? ' fait' : '') + (e.id === ouverte.id ? ' ouverte' : '') + '" data-action="tb-etape" data-id="' + e.id + '"' + (e.id === ouverte.id ? ' aria-current="step"' : '') + '>' +
        '<span class="dm-rond">' + (e.fait ? ic('coche') : (k + 1)) + '</span><span class="dm-nom"><strong>' + DEMARRAGE[e.id][0] + '</strong><small>' + (e.fait ? 'Fait' : e.etat === 'refusee' ? 'Clé refusée : à recoller' : e.etat === 'credit' ? 'Plus de crédit' : DEMARRAGE[e.id][1]) + '</small></span></button></li>').join('') +
      '</ol></div><div class="dm-panneau"><p class="dm-rang">Étape ' + (es.indexOf(ouverte) + 1) + ' sur ' + es.length + (ouverte.fait ? ', faite' : '') + '</p><h3>' + DEMARRAGE[ouverte.id][0] + '</h3>' + panneauDemarrage(ouverte) + '</div></section>';
  }
  function blocCircuit() {
    const c = S.tb.circuit, b = S.tb.battement;
    const vivant = !!(b && b.connu && !b.arretee);
    const n = (id, icone, nom, valeur, unite, aide, lien, alerte) => '<a class="noeud' + (alerte ? ' alerte' : '') + '" href="' + lien + '" data-noeud="' + id + '"><span class="noeud-icone">' + ic(icone) + '</span><span class="noeud-nom">' + nom + '</span>' +
      '<span class="noeud-valeur">' + valeur + '<small>' + unite + '</small></span><span class="noeud-aide">' + aide + '</span></a>';
    return '<section class="carte circuit' + (vivant ? ' vivant' : '') + '" aria-labelledby="ci-titre"><div class="carte-tete"><div><h2 id="ci-titre">Comment une vente se passe</h2><p class="doux">Tu ne touches jamais le produit : le client paie sur ton site, la commande part chez le fournisseur, qui livre le client.</p></div></div>' +
      '<div class="noeuds">' +
      n('produits', 'catalogue', 'Le produit', nombre(c.produits.gardes), c.produits.gardes > 1 ? 'gardés' : 'gardé', 'Tu le choisis dans le catalogue', '#/catalogue') +
      n('sites', 'sites', 'Le site', nombre(c.sites.en_ligne), 'en ligne' + (c.sites.fabrication ? ', ' + c.sites.fabrication + ' en fabrication' : ''), 'L\'équipe le fabrique et le publie', '#/sites') +
      n('paiements', 'carte', 'Le paiement', nombre(c.paiements.commandes), c.paiements.commandes > 1 ? 'commandes en 30 j' : 'commande en 30 j', c.paiements.essai ? 'Clé Stripe d\'essai : rien de réel' : 'Le client paie par carte', '#/commandes') +
      n('fournisseur', 'boite', 'Le fournisseur', nombre(c.fournisseur.a_passer), 'à commander', c.fournisseur.branche ? 'Sami passe la commande chez CJ' : 'CJ n\'est pas branché', '#/commandes', c.fournisseur.a_passer > 0) +
      n('livraison', 'camion', 'La livraison', nombre(c.livraison.en_route), c.livraison.en_route > 1 ? 'colis en route' : 'colis en route', 'Le client reçoit son suivi par email', '#/commandes') +
      n('service', 'messages', 'Le service client', nombre(c.service.messages), 'à traiter', 'Alma prépare les réponses', '#/messages', c.service.messages > 0) +
      '</div></section>';
  }
  function ecart(a, b, bonSiHaut) {
    if (!(b > 0)) return a > 0 ? '<span class="ecart neutre">nouveau</span>' : '<span class="ecart neutre">pas encore de vente</span>';
    const p = Math.round(((a - b) / b) * 100);
    if (p === 0) return '<span class="ecart neutre">stable sur 30 j</span>';
    const bon = (p > 0) === (bonSiHaut !== false);
    return '<span class="ecart ' + (bon ? 'bon' : 'mauvais') + '"><span aria-hidden="true">' + (p > 0 ? '▲' : '▼') + '</span> ' + Math.abs(p) + ' %<span class="sr"> ' + (p > 0 ? 'de plus' : 'de moins') + '</span></span><span class="ecart-ref">que les 30 j d\'avant</span>';
  }
  const MESURES = { ca: ['Ventes', 'Ce que les clients ont payé.', true], marge: ['Marge', 'Ce qu\'il te reste après le fournisseur et le paiement, avant la pub.', true], commandes: ['Commandes', 'Le nombre de commandes payées.', false] };
  function blocCourbe() {
    const s = S.tb.chiffres.serie, m = MESURES[S.tbMesure] ? S.tbMesure : 'ca';
    const table = '<div class="sr"><table><caption>Trente derniers jours, par jour</caption><thead><tr><th>Jour</th><th>Ventes</th><th>Marge</th><th>Commandes</th></tr></thead><tbody>' + s.map((j) => '<tr><td>' + esc(j.jour) + '</td><td>' + eur(j.ca) + '</td><td>' + eur(j.marge) + '</td><td>' + j.commandes + '</td></tr>').join('') + '</tbody></table></div>';
    return '<section class="carte courbe" aria-labelledby="cb-titre"><div class="carte-tete"><div><h2 id="cb-titre">' + MESURES[m][0] + ' par jour</h2><p class="doux" id="cb-sous">Trente derniers jours. ' + MESURES[m][1] + '</p></div>' +
      '<div class="segments" role="group" aria-label="Ce que la courbe montre">' + Object.keys(MESURES).map((k) => '<button type="button" class="seg' + (k === m ? ' actif' : '') + '" aria-pressed="' + (k === m) + '" data-action="tb-mesure" data-mesure="' + k + '">' + MESURES[k][0] + '</button>').join('') + '</div></div>' +
      '<div class="courbe-zone" id="tb-courbe"></div>' + table + '<p class="courbe-pied"><a class="lien-fin" href="#/pilotage">Tous les chiffres' + ic('droite') + '</a></p></section>';
  }
  // une courbe lisse qui ne dépasse jamais ses points (interpolation monotone) : pas de creux inventé sous zéro
  function traceLisse(pts) {
    const n = pts.length, f = (v) => v.toFixed(1);
    if (n < 3) return pts.map((q, k) => (k ? 'L' : 'M') + f(q[0]) + ' ' + f(q[1])).join(' ');
    const dx = [], m = [], t = [];
    for (let k = 0; k < n - 1; k++) { dx[k] = pts[k + 1][0] - pts[k][0]; m[k] = (pts[k + 1][1] - pts[k][1]) / dx[k]; }
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (let k = 1; k < n - 1; k++) t[k] = m[k - 1] * m[k] <= 0 ? 0 : (m[k - 1] + m[k]) / 2;
    for (let k = 0; k < n - 1; k++) {
      if (m[k] === 0) { t[k] = 0; t[k + 1] = 0; continue; }
      const a = t[k] / m[k], b = t[k + 1] / m[k], q = a * a + b * b;
      if (q > 9) { const r = 3 / Math.sqrt(q); t[k] = r * a * m[k]; t[k + 1] = r * b * m[k]; }
    }
    let d = 'M' + f(pts[0][0]) + ' ' + f(pts[0][1]);
    for (let k = 0; k < n - 1; k++) d += ' C' + f(pts[k][0] + dx[k] / 3) + ' ' + f(pts[k][1] + (t[k] * dx[k]) / 3) + ' ' + f(pts[k + 1][0] - dx[k] / 3) + ' ' + f(pts[k + 1][1] - (t[k + 1] * dx[k]) / 3) + ' ' + f(pts[k + 1][0]) + ' ' + f(pts[k + 1][1]);
    return d;
  }
  function dessinerCourbe(premiere) {
    const z = $('#tb-courbe');
    if (!z || !S.tb) return;
    const mes = MESURES[S.tbMesure] ? S.tbMesure : 'ca', enEuros = MESURES[mes][2];
    const s = S.tb.chiffres.serie, vals = s.map((j) => Number(j[mes]) || 0);
    const W = Math.max(320, Math.round(z.clientWidth || 640)), H = 240, g = 50, d = 14, h = 16, b = 28;
    const max = Math.max.apply(null, vals.concat(0)), min = Math.min.apply(null, vals.concat(0));
    // des graduations rondes : trois pas au-dessus de zéro (et ce qu'il faut en dessous, pour un jour de marge négative)
    const pas = (() => { const etendue = Math.max(max, -min); if (!(etendue > 0)) return enEuros ? 10 : 1; const brut = etendue / 4, q = Math.pow(10, Math.floor(Math.log10(brut))); const k = brut / q; const r = (k <= 1 ? 1 : k <= 2 ? 2 : k <= 2.5 && enEuros ? 2.5 : k <= 5 ? 5 : 10) * q; return enEuros ? r : Math.max(1, Math.round(r)); })();
    const haut = max > 0 ? Math.ceil(max / pas) * pas : pas * 3, bas = min < 0 ? Math.floor(min / pas) * pas : 0;
    const x = (k) => g + (k * (W - g - d)) / Math.max(1, s.length - 1), y = (v) => h + (H - h - b) * (1 - (v - bas) / (haut - bas));
    const ligne = traceLisse(vals.map((v, k) => [x(k), y(v)]));
    const texte = (v) => (enEuros ? (Number.isInteger(v) ? nombre(v) : String(v).replace('.', ',')) + (v ? ' €' : '') : nombre(v));
    let grille = '';
    for (let v = bas; v <= haut + 0.001; v += pas) grille += '<line class="cb-grille' + (Math.abs(v) < 0.001 ? ' zero' : '') + '" x1="' + g + '" x2="' + (W - d) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="cb-axe" x="' + (g - 10) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + texte(v) + '</text>';
    const dates = [0, Math.floor((s.length - 1) / 2), s.length - 1].map((k) => '<text class="cb-axe" x="' + x(k).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (k === 0 ? 'start' : k === s.length - 1 ? 'end' : 'middle') + '">' + esc(new Date(s[k].jour + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })) + '</text>').join('');
    const total = vals.reduce((a, v) => a + v, 0), plein = max > 0 || min < 0;
    z.innerHTML = '<svg' + (premiere === true ? ' class="trace"' : '') + ' viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + MESURES[mes][0] + ' par jour sur trente jours, ' + (enEuros ? eur(total) : nombre(total)) + ' au total">' +
      '<defs><linearGradient id="cb-deg" x1="0" x2="0" y1="0" y2="1"><stop class="cb-deg-haut" offset="0"/><stop class="cb-deg-bas" offset="1"/></linearGradient></defs>' + grille + dates +
      (plein ? '<path class="cb-aire" d="' + ligne + ' L' + x(s.length - 1).toFixed(1) + ' ' + y(0).toFixed(1) + ' L' + x(0).toFixed(1) + ' ' + y(0).toFixed(1) + ' Z"/>' : '') + '<path class="cb-ligne" pathLength="1" d="' + ligne + '"/>' +
      (plein ? '<circle class="cb-dernier" cx="' + x(s.length - 1).toFixed(1) + '" cy="' + y(vals[vals.length - 1]).toFixed(1) + '" r="4"/>' : '') +
      '<line class="cb-fil" id="cb-fil" y1="' + h + '" y2="' + (H - b) + '" hidden/><circle class="cb-point" id="cb-point" r="5" hidden/></svg>' +
      '<div class="cb-bulle" id="cb-bulle" hidden></div>' + (plein ? '' : '<p class="cb-vide doux">Pas encore de vente sur la période. La courbe se remplira à la première commande.</p>');
    z._geo = { s, vals, x, y, W, H, g, d, mes, enEuros };
  }
  function survolCourbe(e) {
    const z = $('#tb-courbe');
    if (!z || !z._geo) return;
    const fil = $('#cb-fil', z), pt = $('#cb-point', z), bu = $('#cb-bulle', z), G = z._geo;
    const r = z.getBoundingClientRect();
    if (!e || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) { if (fil) { fil.setAttribute('hidden', ''); pt.setAttribute('hidden', ''); bu.hidden = true; } return; }
    const px = (e.clientX - r.left) * (G.W / r.width);
    const k = Math.max(0, Math.min(G.s.length - 1, Math.round(((px - G.g) / (G.W - G.g - G.d)) * (G.s.length - 1))));
    const j = G.s[k], cx = G.x(k), cy = G.y(G.vals[k]);
    fil.setAttribute('x1', cx); fil.setAttribute('x2', cx); fil.removeAttribute('hidden');
    pt.setAttribute('cx', cx); pt.setAttribute('cy', cy); pt.removeAttribute('hidden');
    const autres = G.mes === 'commandes' ? eur(j.ca) + ' de ventes' : j.commandes + (j.commandes > 1 ? ' commandes' : ' commande') + (G.mes === 'marge' ? ', ' + eur(j.ca) + ' de ventes' : '');
    bu.innerHTML = '<span>' + esc(new Date(j.jour + 'T12:00:00').toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })) + '</span><strong>' + (G.enEuros ? eur(G.vals[k]) : nombre(G.vals[k]) + (G.vals[k] > 1 ? ' commandes' : ' commande')) + '</strong><span>' + autres + '</span>';
    bu.hidden = false;
    const gauche = (cx / G.W) * r.width;
    bu.style.left = Math.max(6, Math.min(r.width - bu.offsetWidth - 6, gauche - bu.offsetWidth / 2)) + 'px';
    bu.style.top = Math.max(0, (cy / G.H) * r.height - bu.offsetHeight - 14) + 'px';
  }
  // l'anneau : n étapes faites sur le total
  function anneau(fait, total, taille) {
    const t = taille || 64, r = t / 2 - 6, pct = total ? Math.round((fait / total) * 100) : 0;
    return '<svg class="anneau" viewBox="0 0 ' + t + ' ' + t + '" width="' + t + '" height="' + t + '" role="img" aria-label="' + fait + ' sur ' + total + '"><circle class="an-fond" cx="' + t / 2 + '" cy="' + t / 2 + '" r="' + r + '"/>' +
      (pct > 0 ? '<circle class="an-val" cx="' + t / 2 + '" cy="' + t / 2 + '" r="' + r + '" pathLength="100" stroke-dasharray="' + pct + ' 100" transform="rotate(-90 ' + t / 2 + ' ' + t / 2 + ')"/>' : '') + '<text x="' + t / 2 + '" y="' + (t / 2 + 5) + '" text-anchor="middle">' + fait + '/' + total + '</text></svg>';
  }
  const TEINTES = ['peche', 'lilas', 'menthe'];
  function carteSiteHero(b, k) {
    const fab = b.statut === 'fabrication', pct = fab && b.avancement.total ? Math.round((b.avancement.faites / b.avancement.total) * 100) : 0;
    const etat = fab ? b.avancement.faites + ' missions faites sur ' + b.avancement.total : b.statut === 'en_ligne' ? (b.ventes ? 'En ligne, ventes ouvertes' : 'En ligne, ventes fermées') : b.statut_nom;
    return '<a class="hs hs-' + TEINTES[k % TEINTES.length] + '" href="#/b/' + b.id + '"><span class="hs-tete"><strong class="ellipse">' + esc(b.nom || 'Nouveau site') + '</strong>' +
      (b.image_url ? '<img class="hs-photo" src="' + esc(b.image_url) + '" alt="" loading="lazy">' : '<span class="hs-rond">' + ic('sites') + '</span>') + '</span>' +
      '<span class="hs-produit">' + esc(b.produit_nom || 'L\'équipe lit le produit') + '</span><span class="hs-etat">' + esc(etat) + '</span>' +
      (fab ? '<span class="hs-pied"><span class="hs-barre" aria-hidden="true"><i style="width:' + pct + '%"></i></span><strong>' + pct + ' %</strong></span>'
        : '<span class="hs-pied pile"><strong>' + prixCourt(b.ca || 0) + '</strong><span class="hs-note">' + nombre(b.commandes || 0) + (b.commandes > 1 ? ' commandes' : ' commande') + ' en 30 jours</span></span>') + '</a>';
  }
  function blocHero() {
    const tb = S.tb, ch = tb.chiffres, t = ch.total, av = ch.avant, es = tb.demarrage.etapes;
    const faites = es.filter((x) => x.fait).length, reste = es.length - faites, urgents = (tb.alertes || []).filter((a) => a.niveau === 'urgent').length;
    const h = new Date().getHours();
    // (« avant ta première vente » seulement tant qu'il n'y en a pas : une boutique qui vend déjà a d'autres priorités)
    const vendu = Number(t.commandes) > 0;
    const phrase = reste && !vendu ? (reste > 1 ? 'Encore ' + reste + ' étapes avant ta première vente.' : 'Plus qu\'une étape avant ta première vente.') : urgents ? (urgents > 1 ? urgents + ' points demandent ton attention.' : 'Un point demande ton attention.') : reste ? (reste > 1 ? 'Encore ' + reste + ' étapes du démarrage à finir.' : 'Une étape du démarrage à finir.') : 'Tout tourne.';
    // la semaine : les sept derniers jours, aujourd'hui marqué
    const sem = ch.serie.slice(-7), maxS = Math.max.apply(null, sem.map((j) => j.ca).concat(0));
    const barres = sem.map((j, k) => {
      const d = new Date(j.jour + 'T12:00:00'), auj = k === sem.length - 1;
      const nom = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
      return '<li class="' + (auj ? 'auj' : '') + '" style="--h:' + (maxS > 0 ? Math.max(5, Math.round((j.ca / maxS) * 100)) : 5) + '%;--k:' + k + '" tabindex="0" aria-label="' + esc(nom) + ' : ' + eur(j.ca) + '"><span class="hb-val">' + eur(j.ca) + '</span><i></i><span class="hb-jour" aria-hidden="true">' + esc(d.toLocaleDateString('fr-FR', { weekday: 'narrow' }).toUpperCase()) + '</span></li>';
    }).join('');
    const stat = (valeur, nom, note) => '<div><dd>' + valeur + '</dd><dt>' + nom + (note ? '<small>' + note + '</small>' : '') + '</dt></div>';
    const ventes = '<section class="hv" aria-labelledby="hv-titre"><div class="hv-gauche"><h2 class="hv-label" id="hv-titre">Ventes, 30 jours</h2><strong class="hv-valeur"' + (t.ca > 0 ? ' data-vers="' + t.ca + '" data-genre="eur"' : '') + '>' + prixCourt(t.ca) + '</strong><p class="hv-ecart">' + ecart(t.ca, av.ca) + '</p></div>' +
      '<div class="hb-zone"><p class="hb-titre">Les sept derniers jours</p><ul class="hb" aria-label="Ventes des sept derniers jours">' + barres + '</ul></div>' +
      '<dl class="hv-stats">' + stat(nombre(t.commandes), t.commandes > 1 ? 'commandes' : 'commande', t.panier_moyen ? 'panier moyen ' + eur(t.panier_moyen) : '') + stat(prixCourt(t.marge), 'de marge avant pub', t.taux_marge != null ? String(t.taux_marge).replace('.', ',') + ' % des ventes' : '') +
      stat(nombre(t.vues), t.vues > 1 ? 'visites' : 'visite', t.conversion != null ? String(t.conversion).replace('.', ',') + ' % achètent' : '') + '</dl></section>';
    // à droite : le démarrage tant qu'il reste des étapes, puis les sites
    const ss = (tb.sites || []).slice(0, reste ? 2 : 3), prochaine = es.find((x) => !x.fait);
    const demarrage = reste ? '<button type="button" class="hs hs-ciel hs-demarrage" data-action="tb-aller-demarrage"><span class="hs-tete"><strong>Pour démarrer</strong>' + anneau(faites, es.length, 52) + '</span>' +
      '<span class="hs-produit">Étape ' + (es.indexOf(prochaine) + 1) + ' : ' + DEMARRAGE[prochaine.id][0].charAt(0).toLowerCase() + DEMARRAGE[prochaine.id][0].slice(1) + '</span><span class="hs-etat">' + (prochaine.etat === 'refusee' ? 'Clé refusée : à recoller' : prochaine.etat === 'credit' ? 'Plus de crédit sur la clé' : DEMARRAGE[prochaine.id][1]) + '</span><span class="hs-pied"><span class="hs-aller">Continuer</span></span></button>' : '';
    const nouveau = ss.length + (reste ? 1 : 0) < 3 ? '<a class="hs hs-nouveau" href="#/catalogue"><span class="hs-plus">' + ic('plus') + '</span><strong>' + (ss.length ? 'Nouveau site' : 'Ton premier site') + '</strong><span>' + (ss.length ? 'Il part d\'un produit du catalogue.' : 'Choisis un produit dans le catalogue : l\'équipe fabrique le site autour.') + '</span></a>' : '';
    return '<section class="hero" aria-label="Où tu en es"><header class="hero-tete"><div><h1><span>' + (h >= 18 || h < 5 ? 'Bonsoir' : 'Bonjour') + '</span> ' + esc(tb.moi.prenom || '') + '</h1><p>' + phrase + '</p></div>' +
      '<time class="hero-date">' + esc(new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })) + '</time></header>' +
      '<div class="hero-grille">' + ventes + '<div class="hero-cartes">' + demarrage + ss.map(carteSiteHero).join('') + nouveau + '</div></div></section>';
  }
  function blocAFaire() {
    const al = S.tb.alertes || [], prochaine = S.tb.demarrage.etapes.find((x) => !x.fait);
    return '<section class="carte afaire" aria-labelledby="af-titre"><div class="carte-tete"><h2 id="af-titre">À faire</h2>' + (S.tb.alertes_total > al.length ? '<a class="lien-fin" href="#/pilotage">Tout voir (' + S.tb.alertes_total + ')' + ic('droite') + '</a>' : '') + '</div>' +
      (al.length ? '<ul>' + al.map((a) => { const nv = PI_NIVEAU[a.niveau] || PI_NIVEAU.info; return '<li><span class="pill ' + nv[0] + '">' + nv[1] + '</span><div class="af-texte"><strong>' + esc(a.titre) + '</strong>' + (a.detail ? '<span class="doux petit">' + esc(a.detail) + '</span>' : '') + '</div>' + (a.lien ? '<a class="btn petit" href="' + esc(a.lien) + '">Ouvrir</a>' : '') + '</li>'; }).join('') + '</ul>'
        : prochaine ? '<ul><li><span class="pill bleu">À faire</span><div class="af-texte"><strong>' + DEMARRAGE[prochaine.id][0] + '</strong><span class="doux petit">C\'est l\'étape ' + (S.tb.demarrage.etapes.indexOf(prochaine) + 1) + ' du démarrage. Le reste s\'affichera ici quand tes sites tourneront.</span></div><button type="button" class="btn petit" data-action="tb-aller-demarrage">Ouvrir</button></li></ul>'
        : '<div class="afaire-vide"><span class="rond-ok">' + ic('coche') + '</span><p><strong>Rien ne t\'attend.</strong><span class="doux">Ce qui demande ton clic s\'affichera ici.</span></p></div>') + '</section>';
  }
  function carteSite(b, compacte) {
    const fond = b.couleurs ? b.couleurs.fond : 'var(--plaque)';
    const prog = b.statut === 'fabrication' ? '<div class="progression" aria-label="' + b.avancement.faites + ' étapes sur ' + b.avancement.total + '"><i style="width:' + Math.round((b.avancement.faites / b.avancement.total) * 100) + '%"></i></div>' : '';
    const gamme = b.gamme && S.gammes && S.gammes[b.gamme] ? '<span class="pill contour">' + esc(S.gammes[b.gamme].nom) + '</span>' : '';
    return '<article class="site' + (compacte ? ' compacte' : '') + '"><a class="site-couverture" href="#/b/' + b.id + '" style="background:' + esc(fond) + '" aria-label="Ouvrir ' + esc(b.nom) + '">' + (b.image_url ? '<img src="' + esc(b.image_url) + '" alt="" loading="lazy">' : '<span class="site-sans">' + ic('sites') + '</span>') +
      '<span class="site-etat"><span class="pill ' + (STATUT_CLASSE[b.statut] || '') + '">' + esc(b.statut_nom) + '</span>' + (b.statut === 'en_ligne' ? '<span class="pill ' + (b.ventes ? 'vert-plein' : 'contour') + '">' + (b.ventes ? 'Ventes ouvertes' : 'Ventes fermées') + '</span>' : '') + '</span></a>' + prog +
      '<div class="site-corps"><div class="site-nom"><a href="#/b/' + b.id + '"><strong>' + esc(b.nom || 'Nouveau site') + '</strong></a>' + gamme + '</div><p class="doux ellipse">' + esc(b.produit_nom || 'L\'équipe lit le produit…') + '</p>' +
      (compacte ? '' : '<dl class="site-chiffres"><div><dt>Ventes 30 j</dt><dd>' + (b.ca != null ? prixCourt(b.ca) : '…') + '</dd></div><div><dt>Commandes</dt><dd>' + (b.commandes != null ? nombre(b.commandes) : '…') + '</dd></div><div><dt>Visites</dt><dd>' + (b.vues != null ? nombre(b.vues) : '…') + '</dd></div></dl>') +
      '<div class="site-pied"><a class="btn petit" href="#/b/' + b.id + '">Ouvrir</a>' + (b.url ? (compacte ? '<a class="btn petit fantome icone" href="' + esc(b.url) + '" target="_blank" rel="noopener" title="Voir le site en ligne" aria-label="Voir le site en ligne">' + ic('dehors') + '</a>' : '<a class="btn petit fantome" href="' + esc(b.url) + '" target="_blank" rel="noopener">Voir le site' + ic('dehors') + '</a>') : '') + (b.prix ? '<span class="mono site-prix">' + eur(b.prix) + '</span>' : '') + '</div></div></article>';
  }
  function blocActivite() {
    const ac = S.tb.activite || [], eq = S.d.equipe || {};
    const icone = { commande: 'carte' };
    return '<section class="carte activite" aria-labelledby="ac-titre"><div class="carte-tete"><h2 id="ac-titre">L\'équipe, en direct</h2></div>' +
      (ac.length ? '<ol>' + ac.slice(0, 9).map((a) => {
        const ag = a.agent ? eq[a.agent] : null;
        return '<li class="' + esc(a.type) + '"><span class="avatar" style="--c:' + esc((ag || {}).couleur || '#5D6C82') + '">' + (ag ? esc(ag.prenom.charAt(0)) : ic(icone[a.type] || 'carte')) + '</span><a href="' + esc(a.lien) + '"><span class="ac-ligne"><strong>' + (ag ? esc(ag.prenom) : 'Paiement') + '</strong> ' + esc(a.titre) + (a.type === 'en_cours' ? '<span class="pulse" aria-label="en cours"></span>' : a.type === 'arret' ? ' <span class="pill rouge">Arrêtée</span>' : '') + '</span>' +
          '<span class="doux petit ellipse">' + esc([a.site, a.detail].filter(Boolean).join(' : ')) + '</span></a><time class="doux petit" datetime="' + esc(a.le) + '">' + ilya(a.le) + '</time></li>';
      }).join('') + '</ol>' : '<p class="doux vide-ligne">L\'équipe n\'a encore rien fait. Elle se met au travail dès qu\'un site est lancé.</p>') + '</section>';
  }
  function rendreTableau() {
    const z = $('#tb');
    if (!z || !S.tb) return;
    z.innerHTML = blocHero() + blocDemarrage() + blocCircuit() + '<div class="tb-deux">' + blocCourbe() + blocAFaire() + '</div>' + blocActivite();
    const premiere = !S.tbVu;
    S.tbVu = true;
    z.classList.toggle('entree', premiere);
    dessinerCourbe(premiere);
    if (premiere) compter(z);
  }
  // les chiffres montent jusqu'à leur valeur (déjà écrite : le compteur ne change rien à ce qui est lu à la fin)
  function compter(racine) {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    $$('[data-vers]', racine).forEach((el) => {
      const fin = Number(el.dataset.vers), eurs = el.dataset.genre === 'eur', texte = el.textContent, duree = 700;
      if (!(fin > 0)) return;
      let t0 = null;
      const pas = (t) => {
        if (t0 === null) t0 = t;
        const p = Math.min(1, (t - t0) / duree), e = 1 - Math.pow(1 - p, 3);
        if (!el.isConnected) return;
        el.textContent = p >= 1 ? texte : nombre(fin * e) + (eurs ? ' €' : '');
        if (p < 1) requestAnimationFrame(pas);
      };
      requestAnimationFrame(pas);
    });
  }

  /* ── le catalogue ── */
  const CAT_VUES = [['', 'Tout'], ['tendances', 'Tendances'], ['nouveautes', 'Nouveautés'], ['videos', 'Avec vidéo'], ['selection', 'Ma sélection']];
  const PUB_VERDICT = { rentable: ['vert', 'Pub payante : peut tenir'], serre: ['jaune', 'Pub payante : serrée'], difficile: ['gris', 'Pub payante : non, contenu gratuit'], perte: ['rouge', 'À perte à ce prix'] };
  const etroit = () => !!(window.matchMedia && window.matchMedia('(max-width: 860px)').matches);
  function filtresCat() { if (!S.cat) S.cat = { f: { q: '', univers: '', gamme: '', rayon: '', pays: '', vue: '', tri: '', ce: false, page: 1 }, d: null, n: 0 }; return S.cat.f; }
  function vueCatalogue() {
    filtresCat();
    return '<div class="cat" id="cat"><div class="cat-tete" id="cat-tete"></div><div id="cat-corps"><div class="cat-grille" aria-busy="true">' + new Array(12).fill('<div class="prod squelette-prod"><div class="squelette s-image"></div><div class="squelette s-ligne"></div><div class="squelette s-ligne courte"></div></div>').join('') + '</div></div></div><aside id="fiche" class="tiroir fiche" hidden></aside>';
  }
  async function chargerCatalogue(garderPage) {
    const f = filtresCat();
    if (!garderPage) f.page = 1;
    const n = ++S.cat.n;
    const corps = $('#cat-corps');
    if (corps && S.cat.d) corps.classList.add('charge');
    try {
      const p = { page: f.page };
      ['q', 'univers', 'gamme', 'rayon', 'pays', 'vue', 'tri'].forEach((k) => { if (f[k]) p[k] = f[k]; });
      if (f.ce) p.ce = '1';
      const d = await lire('catalogue', p);
      if (n !== S.cat.n || S.vue !== 'catalogue') return;
      S.cat.d = d; S.gammes = d.gammes;
      if (S.d && S.d.moi) S.d.moi.selection = d.selection;
      rendreCatalogue();
      traduireCatalogue();
    } catch (e) {
      if (n !== S.cat.n || S.vue !== 'catalogue') return;
      S.cat.d = S.cat.d || { branche: true, produits: [], univers: [], gammes: {}, pays: {}, tris: {}, rayons: [], total: 0, pages: 1, page: 1 };
      rendreCatalogue(e.message);
    }
  }
  function teteCatalogue() {
    const d = S.cat.d, f = S.cat.f;
    const puce = (cle, nom) => '<button type="button" class="puce' + (f.univers === cle ? ' active' : '') + '" data-action="cat-univers" data-cle="' + esc(cle) + '" aria-pressed="' + (f.univers === cle) + '">' + esc(nom) + '</button>';
    const opt = (v, nom, sel) => '<option value="' + esc(v) + '"' + (sel ? ' selected' : '') + '>' + esc(nom) + '</option>';
    const selection = f.vue === 'selection';
    const actifs = [f.gamme, f.rayon, f.pays, f.tri, f.ce ? '1' : ''].filter(Boolean).length;
    return '<div class="cat-ligne"><form class="cat-recherche" data-form="cat-recherche" role="search"><label class="sr" for="cat-q">Chercher un produit</label>' + ic('chercher') + '<input id="cat-q" name="q" type="search" value="' + esc(f.q) + '" placeholder="' + (d.traduction ? 'Chercher un produit : cave à vin, gamelle, lampe…' : 'Chercher un produit (en anglais) : wine cooler, pet bowl…') + '" autocomplete="off"' + (selection ? ' disabled' : '') + '></form>' +
      '<div class="segments" role="tablist" aria-label="Ce qui est montré">' + CAT_VUES.map((v) => '<button type="button" role="tab" class="seg' + (f.vue === v[0] ? ' actif' : '') + '" aria-selected="' + (f.vue === v[0]) + '" data-action="cat-vue" data-vue="' + v[0] + '">' + v[1] + (v[0] === 'selection' && d.selection ? ' <span class="compte discret">' + d.selection + '</span>' : '') + '</button>').join('') + '</div><a class="btn fantome cat-idees" href="#/radar" title="Inès cherche ce qui se vend en ce moment et te propose des produits, avec leur niche et leurs chiffres">' + ic('radar') + 'Pas d\'idée ? Demande à Inès</a></div>' +
      (selection ? '' : '<div class="cat-univers" role="group" aria-label="Univers">' + puce('', 'Tous les univers') + (d.univers || []).map((u) => puce(u.cle, u.nom)).join('') + '</div>' +
      '<details class="cat-plus"' + (etroit() && !S.cat.filtresOuverts ? '' : ' open') + '><summary>' + ic('filtres') + 'Filtres' + (actifs ? '<span class="compte">' + actifs + '</span>' : '') + '</summary><div class="cat-filtres"><div class="segments gammes" role="group" aria-label="Gamme">' + [['', 'Toutes les gammes']].concat(Object.keys(d.gammes || {}).map((k) => [k, d.gammes[k].nom])).map((g) => '<button type="button" class="seg' + (f.gamme === g[0] ? ' actif' : '') + '" aria-pressed="' + (f.gamme === g[0]) + '" data-action="cat-gamme" data-gamme="' + g[0] + '"' + (g[0] ? ' title="' + esc(d.gammes[g[0]].aide) + '"' : '') + '>' + esc(g[1]) + '</button>').join('') + '</div>' +
      ((d.rayons || []).length ? '<label class="filtre"><span>Rayon</span><select data-cat="rayon">' + opt('', 'Tout l\'univers', !f.rayon) + d.rayons.map((r) => '<optgroup label="' + esc(r.nom) + '">' + r.feuilles.map((x) => opt(x.id, x.nom, f.rayon === x.id)).join('') + '</optgroup>').join('') + '</select></label>' : '') +
      '<label class="filtre"><span>Expédié depuis</span><select data-cat="pays">' + Object.keys(d.pays || {}).map((k) => opt(k, d.pays[k], f.pays === k)).join('') + '</select></label>' +
      '<label class="filtre"><span>Trier</span><select data-cat="tri">' + opt('', 'Au mieux', !f.tri) + Object.keys(d.tris || {}).map((k) => opt(k, d.tris[k], f.tri === k)).join('') + '</select></label>' +
      '<label class="coche-filtre"><input type="checkbox" data-cat="ce"' + (f.ce ? ' checked' : '') + '><span>Certifié CE</span></label>' +
      '<label class="interrupteur cat-fr" title="Claude traduit les noms et tes recherches, sur ta clé, avec son modèle le moins cher. Le coût réel s\'ajoute à ta dépense du jour."><input type="checkbox" data-cat="fr"' + (d.traduction ? ' checked' : '') + (d.claude !== 'ok' ? ' disabled' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Noms en français <small class="doux">' + (d.claude !== 'ok' ? 'clé Claude à brancher' : 'sur ta clé Claude') + '</small></span></label></div></details>');
  }
  function carteCatalogue(p, k) {
    const e = p.eco, v = e ? PUB_VERDICT[e.pub] || PUB_VERDICT.difficile : null;
    const nom = p.nom_fr || p.nom;
    return '<article class="prod' + (typeof k === 'number' ? ' entre" style="--k:' + Math.min(k, 14) : '') + '" data-pid="' + esc(p.pid) + '"><button type="button" class="prod-image" data-action="cat-fiche" data-pid="' + esc(p.pid) + '" aria-label="Ouvrir la fiche : ' + esc(nom) + '"><img src="' + esc(p.image) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' +
      '<span class="prod-marques">' + (p.video ? '<span class="marque-p">' + ic('video') + 'Vidéo</span>' : '') + (p.ce ? '<span class="marque-p">CE</span>' : '') + (p.port_offert ? '<span class="marque-p">Port offert</span>' : '') + '</span></button>' +
      '<button type="button" class="prod-garder' + (p.garde ? ' garde' : '') + '" data-action="cat-garder" data-pid="' + esc(p.pid) + '" aria-pressed="' + !!p.garde + '" title="' + (p.garde ? 'Retirer de ma sélection' : 'Garder dans ma sélection') + '" aria-label="' + (p.garde ? 'Retirer de ma sélection' : 'Garder dans ma sélection') + '">' + ic('signet') + '</button>' +
      '<div class="prod-corps"><h3 class="prod-nom" data-nom title="' + esc(p.nom) + '">' + esc(nom) + '</h3>' +
      (e ? '<dl class="prod-chiffres"><div><dt>Coût rendu</dt><dd>' + (e.port_estime ? '≈ ' : '') + eur(e.rendu) + '</dd></div><div><dt>À vendre</dt><dd>' + prixCourt(e.prix) + '</dd></div><div class="marge"><dt>Marge</dt><dd>' + eur(e.marge) + '</dd></div></dl>' +
        '<p class="prod-pied"><span class="point ' + v[0] + '" aria-hidden="true"></span><span>' + v[1] + '</span></p>' : '<p class="doux petit">Prix à relire sur la fiche.</p>') +
      (p.interdit ? '<p class="petit rouge-texte">À éviter : c\'est ' + esc(p.interdit) + '.</p>' : '') +
      (p.listes != null ? '<p class="prod-meta doux" title="Nombre de boutiques qui ont ajouté ce produit chez le fournisseur, et pièces en stock">' + (p.listes > 0 ? nombre(p.listes) + (p.listes > 1 ? ' boutiques' : ' boutique') : 'Pas encore vendu ailleurs') + (p.stock ? ', ' + nombre(p.stock) + ' en stock' : '') + '</p>' : '') + '</div></article>';
  }
  function rendreCatalogue(erreur) {
    const d = S.cat.d, f = S.cat.f, tete = $('#cat-tete'), corps = $('#cat-corps');
    if (!tete || !corps || !d) return;
    corps.classList.remove('charge');
    if (!d.branche && f.vue !== 'selection') {
      tete.innerHTML = '';
      corps.innerHTML = '<section class="carte cat-brancher"><div><h1>De vrais produits, de vraies photos, de vrais prix</h1><p class="doux">Le catalogue est celui de ton fournisseur, CJ Dropshipping : des centaines de milliers de produits, stockés en Chine et, pour une partie, dans ses entrepôts d\'Europe, qu\'il envoie directement à tes clients. Dès que ta clé est branchée, tu les parcours ici, chacun avec ce qu\'il te coûte, le prix auquel le vendre et ce qu\'il te reste.</p>' +
        PAS_CJ +
        '<form data-form="tb-cle-cj" class="cle-form"><label class="champ"><span class="sr">Clé API CJ</span><input name="cle" type="password" autocomplete="off" placeholder="CJ…@api@…" required></label><button class="btn noir" type="submit">Brancher le fournisseur</button></form>' +
        '<p class="petit doux">Rien n\'est commandé ni payé par cette clé tant que tu ne l\'as pas décidé : elle sert d\'abord à lire le catalogue et les frais de port.</p></div>' +
        '<ul class="cat-promesses"><li>' + ic('catalogue') + '<span><strong>Tu parcours</strong>Par univers, par gamme de prix, par entrepôt.</span></li><li>' + ic('chiffres') + '<span><strong>Tu compares</strong>Coût rendu, prix conseillé, marge, pour chaque produit.</span></li><li>' + ic('sites') + '<span><strong>Tu lances</strong>« Créer le site » : l\'équipe fabrique tout à partir de la fiche.</span></li></ul></section>';
      return;
    }
    tete.innerHTML = teteCatalogue();
    const ps = d.produits || [];
    const resume = f.vue === 'selection' ? (ps.length ? ps.length + (ps.length > 1 ? ' produits gardés' : ' produit gardé') : '') : (d.total ? nombre(d.total) + (d.total >= 6000 ? ' produits et plus' : d.total > 1 ? ' produits' : ' produit') : '') + (d.q_en ? ' pour « ' + esc(d.q_en) + ' »' : '');
    const taux = d.taux ? '1 $ = ' + String(d.taux.usd).replace('.', ',') + ' €' + (d.taux.source === 'BCE' ? ' (BCE)' : '') : '';
    corps.innerHTML = (erreur ? '<div class="alerte rouge">' + esc(erreur) + ' <button class="btn petit" data-action="cat-recharger">Réessayer</button></div>' : '') +
      '<div class="cat-resume"><span>' + resume + '</span><span class="doux petit">' + [taux, d.assujetti ? 'Chiffres hors TVA' : 'En franchise de TVA, la TVA d\'import est un coût', 'Le port est estimé tant que la fiche n\'est pas ouverte'].filter(Boolean).join('. ') + '.' + '</span></div>' +
      (ps.length ? '<div class="cat-grille">' + ps.map((x, k) => carteCatalogue(x, k)).join('') + '</div>' +
        (d.pages > 1 ? '<nav class="cat-pages" aria-label="Pages"><button class="btn petit" data-action="cat-page" data-page="' + (d.page - 1) + '"' + (d.page <= 1 ? ' disabled' : '') + '>' + ic('gauche') + 'Précédente</button><span class="mono doux">Page ' + d.page + ' sur ' + d.pages + '</span><button class="btn petit" data-action="cat-page" data-page="' + (d.page + 1) + '"' + (d.page >= d.pages ? ' disabled' : '') + '>Suivante' + ic('droite') + '</button></nav>' : '')
        : erreur ? '' : '<div class="vide-carte grand"><p><strong>' + (f.vue === 'selection' ? 'Ta sélection est vide.' : 'Aucun produit pour ces critères.') + '</strong><span class="doux">' + (f.vue === 'selection' ? 'Sur une fiche ou une carte, le signet garde un produit ici pour décider plus tard.' : (d.traduction ? 'Élargis la gamme ou l\'entrepôt, ou essaie un autre mot.' : 'Le catalogue du fournisseur est en anglais : cherche « wine cooler » plutôt que « cave à vin », ou allume « Noms en français ».')) + '</span></p>' + (f.vue === 'selection' ? '<button class="btn noir" data-action="cat-vue" data-vue="">Parcourir le catalogue</button>' : '<button class="btn" data-action="cat-vider">Enlever les filtres</button>') + '</div>') + (f.vue !== 'selection' && d.branche ? blocRecherchesCj(d) : '');
  }
  // Pas dans le catalogue ? CJ le cherche chez ses usines (gratuit, dix par jour) ; ce qu'il trouve s'ouvre ici
  const ETAT_RECHERCHE = { en_cours: ['gris', 'CJ cherche'], trouve: ['vert', 'Trouvé'], echec: ['rouge', 'Pas trouvé'] };
  const imageSure = (u) => /^https:\/\/[^/]*(cjdropshipping\.com|aliyuncs\.com|alicdn\.com)\//i.test(String(u || ''));
  function blocRecherchesCj(d) {
    const rs = d.recherches || [], pre = S.cat.pre || {};
    return '<section class="carte-blanche cat-cj" id="cat-cj"><div class="cat-cj-tete"><h2>Pas dans le catalogue ?</h2><p class="doux petit">Colle la page où tu l\'as vu (AliExpress, Amazon, TikTok, une boutique) : CJ le cherche chez ses usines et l\'ajoute à son catalogue, en général sous 24 heures. Gratuit, ' + (d.recherches_jour || 10) + ' recherches par jour au plus. Trouvé, il s\'ouvre ici avec ses vrais prix, et tu crées le site.</p></div>' +
      '<form data-form="cj-chercher" class="formulaire cat-cj-form" novalidate>' +
      '<label class="champ"><span>Le produit</span><input name="nom" maxlength="200" required placeholder="Ex. : sunset projection lamp" autocomplete="off" value="' + esc(pre.nom || '') + '"></label>' +
      '<label class="champ"><span>La page où tu l\'as vu</span><input name="lien" type="url" placeholder="https://..." autocomplete="off" value="' + esc(pre.lien || '') + '"></label>' +
      '<label class="champ"><span>L\'adresse d\'une photo <small class="doux">si la page ne se lit pas</small></span><input name="image" type="url" placeholder="https://....jpg" autocomplete="off"></label>' +
      '<label class="champ"><span>Prix d\'achat visé <small class="doux">facultatif</small></span><div class="avec-unite"><input name="prix_usd" type="number" min="0" step="0.5" inputmode="decimal"><span>$</span></div></label>' +
      '<label class="champ cat-cj-large"><span>Ce qui compte <small class="doux">couleur, taille, matière ; en anglais si tu peux</small></span><input name="remarque" maxlength="200" autocomplete="off" value="' + esc(pre.remarque || '') + '"></label>' +
      '<label class="case petit"><input type="checkbox" name="similaire" checked> Un produit très proche me va aussi</label>' +
      '<div class="video-actions"><button class="btn noir" type="submit">Le faire chercher par CJ</button></div></form>' +
      (rs.length ? '<ul class="cat-cj-liste">' + rs.map((x) => {
        const e = ETAT_RECHERCHE[x.statut] || ETAT_RECHERCHE.en_cours;
        return '<li>' + (imageSure(x.image) ? '<img src="' + esc(x.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '<span class="cat-cj-vide" aria-hidden="true">' + ic('catalogue') + '</span>') +
          '<div><strong>' + esc(x.nom) + '</strong><span class="petit doux">' + (x.statut === 'echec' ? esc(x.raison || 'CJ ne l\'a pas trouvé.') : x.statut === 'trouve' ? 'Dans le catalogue de CJ.' : 'Demandé le ' + esc(dateCourte(String(x.le || '').slice(0, 10))) + '.') + (x.numero ? ' N° ' + esc(x.numero) + '.' : '') + '</span></div>' +
          '<span class="pill ' + e[0] + '">' + e[1] + '</span>' + (x.statut === 'trouve' && x.pid ? '<button type="button" class="btn petit" data-action="cat-fiche" data-pid="' + esc(x.pid) + '">Voir la fiche</button>' : '') + '</li>';
      }).join('') + '</ul>' : '') + '</section>';
  }
  // les noms en français, s'ils sont allumés : demandés pour ceux qui manquent, posés sur les cartes quand ils arrivent
  async function traduireCatalogue() {
    const d = S.cat.d;
    if (!d || !d.traduction || d.claude !== 'ok' || S.cat.f.vue === 'selection') return;
    const manque = (d.produits || []).filter((p) => !p.nom_fr).map((p) => ({ pid: p.pid, nom: p.nom }));
    if (!manque.length) return;
    const n = S.cat.n;
    try {
      const r = await agir('catalogue_noms', { produits: manque });
      if (n !== S.cat.n || !S.cat.d) return;
      S.cat.d.produits.forEach((p) => { if (r.noms[p.pid]) { p.nom_fr = r.noms[p.pid]; const el = $('.prod[data-pid="' + CSS.escape(p.pid) + '"] [data-nom]'); if (el) { el.textContent = p.nom_fr; el.classList.add('traduit'); } } });
    } catch (e) { /* les noms restent ceux du fournisseur */ }
  }
  function produitDuCatalogue(pid) { return ((S.cat && S.cat.d && S.cat.d.produits) || []).find((p) => p.pid === pid) || null; }
  async function garderProduit(pid, bouton) {
    const p = produitDuCatalogue(pid) || (S.cat.fiche && S.cat.fiche.pid === pid ? { pid, nom: S.cat.fiche.nom, nom_fr: S.cat.fiche.nom_fr, image: S.cat.fiche.images[0], prix_usd: S.cat.fiche.prix_usd, listes: S.cat.fiche.listes, garde: S.cat.fiche.garde } : null);
    if (!p) return;
    const retirer = !!p.garde;
    if (bouton) bouton.disabled = true;
    try {
      const r = await agir('catalogue_garder', retirer ? { pid, retirer: true } : { pid, produit: { nom: p.nom, nom_fr: p.nom_fr, image: p.image, prix_usd: p.prix_usd, listes: p.listes } });
      p.garde = !retirer;
      const liste = produitDuCatalogue(pid); if (liste) liste.garde = !retirer;
      if (S.cat.fiche && S.cat.fiche.pid === pid) S.cat.fiche.garde = !retirer;
      if (S.cat.d) S.cat.d.selection = r.selection;
      if (S.d && S.d.moi) S.d.moi.selection = r.selection;
      toast(retirer ? 'Retiré de ta sélection' : 'Gardé dans ta sélection', 'ok');
      if (S.cat.f.vue === 'selection' && retirer) { S.cat.d.produits = S.cat.d.produits.filter((x) => x.pid !== pid); }
      rendreCatalogue(); majCoquille();
      if (S.cat.fiche && S.cat.fiche.pid === pid) rendreFiche();
    } catch (e) { toast(e.message, 'ko'); if (bouton && bouton.isConnected) bouton.disabled = false; }
  }
  async function ouvrirFiche(pid) {
    const z = $('#fiche');
    if (!z) return;
    const p = produitDuCatalogue(pid);
    S.cat.fiche = null; S.cat.ficheVue = 0;
    z.hidden = false;
    z.innerHTML = '<div class="tiroir-tete"><div><p class="fiche-rayon">Fiche du fournisseur</p><h2>' + esc(p ? (p.nom_fr || p.nom) : 'Produit') + '</h2></div><button class="btn fantome icone" data-action="cat-fermer" aria-label="Fermer la fiche">' + ic('fermer') + '</button></div><div class="tiroir-corps"><div class="squelette s-image"></div><div class="squelette s-ligne"></div><div class="squelette s-bloc"></div></div>';
    const n = S.cat.nf = (S.cat.nf || 0) + 1;
    try {
      const r = await lire('catalogue_fiche', Object.assign({ pid }, p && p.ce != null ? { ce: p.ce ? '1' : '0' } : {}));
      if (S.vue !== 'catalogue' || z.hidden || n !== S.cat.nf) return;
      S.cat.fiche = r.fiche; S.gammes = r.gammes;
      if (p && p.nom_fr && !r.fiche.nom_fr) r.fiche.nom_fr = p.nom_fr;
      if (p && r.fiche.eco) { p.eco = r.fiche.eco; const carte = $$('.prod[data-pid]').find((x) => x.dataset.pid === pid); if (carte) carte.outerHTML = carteCatalogue(p); }
      rendreFiche();
    } catch (e) { if (!z.hidden && n === S.cat.nf) $('.tiroir-corps', z).innerHTML = '<div class="vide"><p>' + esc(e.message) + '</p><button class="btn" data-action="cat-fiche" data-pid="' + esc(pid) + '">Réessayer</button></div>'; }
  }
  function fermerFiche() { const z = $('#fiche'); if (z) { z.hidden = true; z.innerHTML = ''; } if (S.cat) S.cat.fiche = null; }
  function rendreFiche() {
    const z = $('#fiche'), f = S.cat && S.cat.fiche;
    if (!z || !f) return;
    const e = f.eco, v = PUB_VERDICT[e.pub] || PUB_VERDICT.difficile, k = Math.min(S.cat.ficheVue || 0, f.images.length - 1);
    const ligne = (l, val, note) => '<div><dt>' + l + '</dt><dd>' + val + (note ? '<small class="doux">' + note + '</small>' : '') + '</dd></div>';
    z.innerHTML = '<div class="tiroir-tete"><div><p class="fiche-rayon">Fiche du fournisseur' + (f.rayon ? ', rayon ' + esc(f.rayon.split(' › ').pop()) : '') + '</p><h2>' + esc(f.nom_fr || f.nom) + '</h2>' + (f.nom_fr ? '<p class="doux petit">' + esc(f.nom) + '</p>' : '') + '</div><button class="btn fantome icone" data-action="cat-fermer" aria-label="Fermer la fiche">' + ic('fermer') + '</button></div>' +
      '<div class="tiroir-corps">' +
      '<div class="fiche-galerie"><div class="fiche-grande"><img src="' + esc(f.images[k] || '') + '" alt="' + esc(f.nom_fr || f.nom) + '" referrerpolicy="no-referrer"></div>' + (f.images.length > 1 ? '<div class="fiche-vignettes">' + f.images.map((u, i) => '<button type="button" class="' + (i === k ? 'active' : '') + '" data-action="cat-photo" data-k="' + i + '" aria-label="Photo ' + (i + 1) + '"><img src="' + esc(u) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></button>').join('') + '</div>' : '') + '</div>' +
      '<section class="fiche-chiffres"><div class="fiche-ch-tete"><h3>Ce que ça rapporte</h3><span class="pill ' + v[0] + '">' + v[1] + '</span></div>' +
      '<dl class="fiche-eco">' + ligne('Achat', eur(e.achat), usd(f.prix_usd) + (f.prix_usd_max > f.prix_usd ? ' à ' + usd(f.prix_usd_max) + ' selon le modèle' : '')) + ligne('Port vers la France', eur(e.port), e.port_estime ? (e.port_au_poids ? 'estimé d\'après le poids (' + String(e.port_au_poids >= 1000 ? (Math.round(e.port_au_poids / 100) / 10).toString().replace('.', ',') + ' kg' : e.port_au_poids + ' g') + ')' : 'estimé') : 'devis du fournisseur') +
      (e.hors_ue ? ligne('Douane et TVA d\'import', eur(e.detail.droit + e.detail.tva_import), 'colis venu de hors d\'Europe') : '') + ligne('Coût rendu', '<strong>' + eur(e.rendu) + '</strong>') + ligne('Prix de vente conseillé', '<strong>' + prixCourt(e.prix) + '</strong>', '× ' + String(e.multiple).replace('.', ',') + ' le coût') +
      ligne('Frais de paiement', eur(e.paiement)) + '<div class="total"><dt>Marge par vente, avant pub</dt><dd><strong>' + eur(e.marge) + '</strong><small class="doux">' + String(e.taux_marge).replace('.', ',') + ' % du prix</small></dd></div></dl>' +
      '<p class="petit doux">Une pub payante coûte en moyenne ' + eur(e.cpa_moyen) + ' par vente (estimation à 0,45 € le clic et 2 % d\'acheteurs). ' + (e.marge > e.cpa_moyen ? 'Ta marge la couvre.' : 'Ta marge ne la couvre pas : ce produit se vend par du contenu gratuit, des lots, ou plus cher.') + '</p></section>' +
      ((f.livraisons || []).length ? '<section><h3>Livraison vers la France</h3><ul class="fiche-livraisons">' + f.livraisons.map((l, i) => '<li' + (i === 0 ? ' class="meilleure"' : '') + '><div><strong>Depuis ' + (l.depuis === 'CN' ? 'la Chine' : l.depuis === 'FR' ? 'la France' : 'l\'' + esc(l.pays)) + '</strong><span class="doux petit">' + esc(l.transporteur) + (l.delai_min ? ' · ' + l.delai_min + ' à ' + l.delai_max + ' jours' : '') + '</span></div><div class="mono">' + eur(l.port) + '<small class="doux">rendu ' + eur(l.eco.rendu) + '</small></div></li>').join('') + '</ul></section>' : '') +
      ((f.stock || []).length ? '<section><h3>Stock</h3><div class="fiche-stock">' + f.stock.map((s) => '<span class="pill ' + (s.europe ? 'vert' : 'contour') + '">' + esc(s.pays) + ' · ' + nombre(s.total) + '</span>').join('') + '</div></section>' : '') +
      (f.variantes.length > 1 ? '<section><h3>' + f.variantes.length + ' modèles</h3><div class="fiche-variantes">' + f.variantes.slice(0, 24).map((x) => '<span class="variante">' + (x.image ? '<img src="' + esc(x.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : '') + '<span>' + esc(x.nom) + '</span><span class="mono doux">' + (x.prix_usd ? usd(x.prix_usd) : '') + '</span></span>').join('') + '</div></section>' : '') +
      '<section><h3>Le produit</h3><dl class="fiche-faits">' + [f.poids ? ['Poids', nombre(f.poids) + ' g'] : null, f.variantes[0] && f.variantes[0].dimensions ? ['Dimensions', f.variantes[0].dimensions.map((x) => String(Math.round(x / 10)).replace('.', ',')).join(' × ') + ' cm'] : null, f.matieres.length ? ['Matières', f.matieres.join(', ')] : null, f.emballage.length ? ['Emballage', f.emballage.join(', ')] : null,
        f.listes != null ? ['Vendu par', nombre(f.listes) + (f.listes > 1 ? ' boutiques' : ' boutique')] : null, f.sku ? ['Référence', f.sku] : null].filter(Boolean).map((x) => '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>').join('') + '</dl>' +
      (f.description ? '<details class="fiche-description"><summary>La description du fournisseur (en anglais)</summary><p>' + esc(f.description).replace(/\n/g, '<br>') + '</p></details>' : '') + '</section>' +
      '<section class="fiche-conformite"><h3>Avant de vendre en Europe</h3><p class="petit">' + (f.conformite.ce === true ? 'Le fournisseur déclare une certification CE. ' : f.conformite.ce === false ? 'Le fournisseur ne déclare pas de certification CE. ' : '') + 'La loi demande d\'afficher sur ta page : ' + esc(f.conformite.a_demander.join(', ')) + '. L\'onglet « Vente » du site prépare le message à envoyer au fournisseur.</p></section>' +
      '<p class="petit"><a href="' + esc(f.url) + '" target="_blank" rel="noopener">Voir la fiche chez CJ Dropshipping' + ic('dehors') + '</a></p></div>' +
      '<div class="fiche-pied"><button class="btn" data-action="cat-garder" data-pid="' + esc(f.pid) + '" aria-pressed="' + !!f.garde + '">' + ic('signet') + (f.garde ? 'Gardé' : 'Garder') + '</button><button class="btn noir grand" data-action="cat-lancer" data-pid="' + esc(f.pid) + '">Créer le site</button></div>';
  }
  // la fenêtre de lancement : la gamme (elle donne le ton à l'équipe), le prix visé, des consignes
  function ouvrirLancement() {
    const f = S.cat && S.cat.fiche;
    if (!f) return;
    const g = S.gammes || {}, m = S.d.moi;
    const el = document.createElement('div');
    el.className = 'modale';
    el.innerHTML = '<form class="modale-carte large lancement" data-form="cat-lancer" role="dialog" aria-modal="true" aria-labelledby="la-titre"><h3 id="la-titre">Créer le site de ce produit</h3><p class="doux">' + esc(f.nom_fr || f.nom) + '</p>' +
      '<fieldset><legend>Comment veux-tu le vendre ?</legend><div class="gammes-choix">' + Object.keys(g).map((k) => '<label class="gamme-choix"><input type="radio" name="gamme" value="' + k + '"' + (k === f.gamme ? ' checked' : '') + '><span><strong>' + esc(g[k].nom) + '</strong><small>' + esc(g[k].vente) + '</small><em>' + esc(g[k].aide) + '</em></span></label>').join('') + '</div></fieldset>' +
      '<div class="grille-2"><label class="champ"><span>Prix de vente visé</span><div class="avec-unite"><input name="prix" type="number" min="4" max="5000" step="0.1" value="' + esc(f.eco.prix) + '" required><span>€</span></div><small>Conseillé : ' + prixCourt(f.eco.prix) + ' pour ' + eur(f.eco.rendu) + ' de coût rendu.</small></label>' +
      '<label class="champ"><span>Consignes pour l\'équipe <em class="doux">facultatif</em></span><textarea name="notes" rows="3" maxlength="900" placeholder="Ex. vise les propriétaires de grands chiens, ton sobre."></textarea></label></div>' +
      (m.claude_etat !== 'ok' ? '<div class="alerte rouge">Ta clé Claude ' + (m.claude_etat === 'absente' ? 'n\'est pas branchée' : m.claude_etat === 'credit' ? 'n\'a plus de crédit' : 'est refusée') + ' : l\'équipe ne pourra pas travailler. <a href="#/">Règle-la depuis l\'accueil.</a></div>' : '<p class="petit doux">L\'équipe travaille sur ta clé Claude. Chaque étape affiche ce qu\'elle a coûté, et tout s\'arrête à ton budget du jour (' + usd(m.budget_jour) + '). Le site se publie ventes fermées : tu ouvres le paiement quand il te va.</p>') +
      '<div class="modale-actions"><button class="btn fantome" type="button" data-r="non">Annuler</button><button class="btn noir" type="submit"' + (m.claude_etat !== 'ok' ? ' disabled' : '') + '>Lancer l\'équipe</button></div></form>';
    document.body.appendChild(el);
    const fin = () => { el.remove(); document.removeEventListener('keydown', clavier); };
    const clavier = (e) => { if (e.key === 'Escape') fin(); };
    document.addEventListener('keydown', clavier);
    el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-r="non"]') || e.target.closest('a[href]')) fin(); });
    el._fin = fin;
    const premier = $('input[name="gamme"]:checked', el); if (premier) premier.focus();
  }

  /* ── les sites ── */
  function vueSites() {
    const bs = S.d.boutiques;
    const parB = new Map(((S.tb && S.tb.sites) || []).map((x) => [x.id, x]));
    const nouveau = '<a class="site nouveau" href="#/catalogue"><span class="site-plus">' + ic('plus') + '</span><strong>Nouveau site</strong><span class="doux">Choisis un produit dans le catalogue</span></a>';
    return '<div class="page large"><div class="page-tete rangee-tete"><div><h1>Sites</h1><p class="doux">Chaque site vend un produit, sous sa propre marque. L\'équipe le fabrique, le publie et le tient à jour.</p></div><div class="rangee"><a class="btn" href="#/nouvelle">J\'ai déjà un produit</a></div></div>' +
      '<div class="sites-grille">' + bs.map((b) => carteSite(Object.assign({}, b, parB.get(b.id) ? { ca: parB.get(b.id).ca, vues: parB.get(b.id).vues, commandes: parB.get(b.id).commandes, gamme: parB.get(b.id).gamme } : {}))).join('') + nouveau + '</div></div>';
  }

  /* ── les gestes ── */
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const t = f.dataset.form;
    if (t === 'connexion') {
      const err = $('.erreur', f), b = $('button', f);
      err.hidden = true; b.disabled = true;
      try { await agir('connexion', { identifiant: f.identifiant.value.trim(), mdp: f.mdp.value }); S.etat = await lire('etat'); if (S.etat.ouvert) await charger(); const retour = S.etat.ouvert ? retourLiaison() : null; rendre(); if (retour) finirLiaison(retour); }
      catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
      return;
    }
    if (t === 'creer') return creer(f);
    if (t === 'maison') return creerMaison(f);
    if (t === 'formats') return etudierFormats(f);
    if (t === 'maison-regler') {
      const secteur = f.secteur.value.trim(), gamme = (f.querySelector('input[name="gamme"]:checked') || {}).value;
      if (secteur.length < 3) { toast('Donne le secteur de la maison.', 'ko'); f.secteur.focus(); return; }
      if (f.dataset.recomposer && !(await confirmer('Recomposer l\'assortiment ?', 'Nils cherche de nouveau dans le catalogue de ton fournisseur et propose un autre assortiment, qui remplace celui-ci. Quelques centimes sur ta clé Claude. Rien n\'est acheté.', 'Recomposer'))) return;
      const bt = $('button[type="submit"]', f); if (bt) bt.disabled = true;
      try { const r = await agir('maison_regler', Object.assign({ id: S.b.id, secteur, gamme }, f.notes ? { notes: f.notes.value.trim() } : {})); S.sale = false; S.b = null; appliquer(r.boutique, true); demarrerSuivi(); toast('Nils repart avec « ' + secteur + ' »', 'ok'); }
      catch (x) { toast(x.message, 'ko'); if (bt) bt.disabled = false; }
      return;
    }
    if (t === 'maison-consignes') {
      const secteur = f.secteur.value.trim();
      if (secteur.length < 3) { toast('Donne le secteur de la maison.', 'ko'); f.secteur.focus(); return; }
      const bt = $('button[type="submit"]', f); if (bt) bt.disabled = true;
      const collections = Array.from(f.querySelectorAll('input[data-cle]')).map((i) => ({ cle: i.getAttribute('data-cle'), nom: i.value.trim() })).filter((x) => x.nom.length >= 2);
      const pieces = Array.from(f.querySelectorAll('select[data-piece]')).map((s) => ({ id: Number(s.getAttribute('data-piece')), collection: s.value }));
      try { const r = await agir('maison_consignes', { id: S.b.id, secteur, notes: f.notes.value.trim(), collections, pieces }); S.sale = false; S.b = null; appliquer(r.boutique, true); toast('Consignes enregistrées : l\'équipe les lit à sa prochaine mission', 'ok'); }
      catch (x) { toast(x.message, 'ko'); if (bt) bt.disabled = false; }
      return;
    }
    if (t === 'trio') return proposerTrio(f);
    if (t === 'vendeur') return enregistrerVendeur(f);
    if (t === 'stripe') {
      try { const r = await agir('cle_stripe', { cle: f.cle.value }); S.d.stripe = r.stripe; toast('Stripe branché (' + (r.stripe.mode === 'test' ? 'mode test' : 'mode réel') + ')', 'ok'); majCoquille(); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'commande') return enregistrerCommande(f);
    if (t === 'pi-pub') {
      const bt = $('button[type="submit"]', f);
      bt.disabled = true;
      try { await agir('pilotage_pub', { id: Number(f.id.value), jour: f.jour.value, montant: f.montant.value.trim() }); toast('Pub notée', 'ok'); await chargerPilotage(); }
      catch (x) { toast(x.message, 'ko'); if (bt.isConnected) bt.disabled = false; }
      return;
    }
    if (t === 'av-repondre') return agirAvis('avis_repondre', { avis: Number(f.dataset.id), texte: f.texte.value.trim() }, f.texte.value.trim() ? 'Réponse enregistrée : elle paraît sous l\'avis' : 'Réponse retirée');
    if (t === 'rb-faire') {
      const idC = Number(f.dataset.id), reste = Number(f.dataset.reste), c0 = (S.commandes || []).find((x) => x.id === idC) || {};
      const centimes = Math.round(Number(String(f.montant.value).replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')) * 100);
      if (!Number.isFinite(centimes) || centimes < 1) return toast('Écris le montant à rendre, par exemple 12,50.', 'ko');
      if (centimes > reste) return toast('Il ne reste que ' + eurC(reste) + ' à rendre sur cette commande.', 'ko');
      const test = (c0.remboursement || {}).mode === 'test';
      if (!(await confirmer('Rembourser ' + eurC(centimes) + ' à ' + ((c0.client || {}).nom || 'ce client') + ' ?', (test ? 'Paiement en mode test : aucun argent ne bouge. ' : '') + 'Stripe rend cet argent sur le moyen de paiement du client : il apparaît sur son compte sous 5 à 10 jours ouvrés. Les frais Stripe du paiement d\'origine ne te sont pas rendus. Un remboursement lancé ne s\'annule pas.' + (f.prevenir.checked ? ' Le client reçoit un email.' : ' Le client ne reçoit pas d\'email.'), 'Rembourser ' + eurC(centimes), true))) return;
      return agirAppro('remboursement_faire', { commande: idC, centimes, reste_vu: reste, prevenir: f.prevenir.checked, motif: f.motif.value.trim() }, $('button[type="submit"]', f));
    }
    if (t === 'reclamation') {
      const idC = Number(f.dataset.id), c0 = (S.commandes || []).find((x) => x.id === idC);
      if (!c0) return;
      const lignes = $$('input[name="ligne"]:checked', f).map((x) => ({ ligne: x.value, quantite: Number((f.elements['q_' + x.value] || {}).value || 1) }));
      if (!lignes.length) return toast('Coche au moins un article en cause.', 'ko');
      if (!f.raison.value) return toast('Choisis la raison dans la liste de CJ.', 'ko');
      const fichiers = Array.from(f.photos.files || []).filter((x) => /^image\/(jpeg|png|webp)$/.test(x.type)).slice(0, 4);
      if ((f.photos.files || []).length > fichiers.length) toast('4 photos au plus, en JPEG, PNG ou WebP : les autres sont laissées de côté.', 'ko');
      if (!(await confirmer('Envoyer la réclamation à CJ ?', 'Elle part au support de CJ avec ton message' + (fichiers.length ? ' et ' + fichiers.length + ' photo' + (fichiers.length > 1 ? 's' : '') : '') + '. Sami relit le fil toutes les deux heures et t\'écrit dès que CJ répond ou tranche.', 'Envoyer à CJ'))) return;
      const bt = $('button[type="submit"]', f);
      bt.disabled = true; bt.textContent = fichiers.length ? 'Envoi des photos…' : 'Envoi…';
      let photos = [];
      try { photos = await deposerPreuves(c0.boutique_id, fichiers); }
      catch (x) { toast(x.message, 'ko'); bt.disabled = false; bt.textContent = 'Envoyer la réclamation à CJ'; return; }
      bt.textContent = 'Envoi à CJ…';
      const d = await agirAppro('reclamation_ouvrir', { commande: idC, probleme: f.probleme.value, lignes, raison: Number(f.raison.value), issue: ($('[name="issue"]:checked', f) || {}).value || 'remboursement', vers: ($('[name="vers"]:checked', f) || {}).value || 'solde', message: f.message.value.trim(), photos }, bt);
      if (d && d.ok) { S.recPrep = null; ouvrirCommande(idC); } else if (bt.isConnected) bt.textContent = 'Envoyer la réclamation à CJ';
      return;
    }
    if (t === 'rec-repondre') return agirAppro('reclamation_repondre', { commande: Number(f.dataset.id), message: f.message.value.trim() }, $('button[type="submit"]', f));
    if (t === 'echantillon') {
      const adresse = { nom: f.nom.value.trim(), ligne1: f.ligne1.value.trim(), ligne2: f.ligne2.value.trim(), cp: f.cp.value.trim(), ville: f.ville.value.trim(), pays: f.pays.value, telephone: f.telephone.value.trim() };
      S.echAdresse = { id: S.b.id, adresse };
      if (!f.vid.value) return toast('Choisis la variante à recevoir.', 'ko');
      const bt = $('button[type="submit"]', f);
      bt.disabled = true; bt.textContent = 'Calcul du prix chez CJ…';
      try { const r = await agir('echantillon_devis', { id: S.b.id, vid: f.vid.value, quantite: Number(f.quantite.value), adresse }); S.echDevis = { id: S.b.id, devis: r.devis }; majPanneau(); }
      catch (x) { toast(x.message, 'ko'); if (bt.isConnected) { bt.disabled = false; bt.textContent = 'Voir le prix'; } }
      return;
    }
    if (t === 'appro-manuel') return agirAppro('appro_manuel', { commande: Number(f.dataset.id), cout_eur: f.cout_eur.value.trim(), reference: f.reference.value.trim() }, $('button[type="submit"]', f));
    if (t === 'ap-chercher' || t === 'ap-correspondance' || t === 'ap-ioss' || t === 'ap-plafonds') {
      const bt = $('button[type="submit"]', f);
      bt.disabled = true;
      try {
        if (t === 'ap-chercher') { const r = await agir('appro_chercher', { id: S.b.id, mots: f.mots.value.trim() }); S.apFiches = { id: S.b.id, mots: r.mots, fiches: r.fiches }; majPanneau(); }
        else if (t === 'ap-correspondance') { const corr = {}; $$('select[data-cle]', f).forEach((x) => { corr[x.dataset.cle] = x.value; }); await apRegler({ correspondance: corr, confirmer: true }, 'Correspondance confirmée : Sami peut préparer les commandes'); }
        else if (t === 'ap-ioss') await apRegler({ ioss_numero: f.numero.value.trim() }, 'Numéro IOSS enregistré');
        else await apRegler({ plafond_usd: Number(String(f.plafond_usd.value).replace(',', '.')), plafond_jour_usd: Number(String(f.plafond_jour_usd.value).replace(',', '.')) }, 'Plafonds enregistrés');
      } catch (x) { toast(x.message, 'ko'); if (bt.isConnected) bt.disabled = false; }
      return;
    }
    if (t === 'rattacher') return agirRetractation(Number(f.dataset.id), { rattacher: f.numero.value.trim().toUpperCase() }, $('button', f));
    if (t === 'radar') return lancerRadar(f);
    if (t === 'cj') {
      try { const r = await agir('cle_cj', { cle: f.cle.value }); S.d.moi.cj = true; S.d.moi.cj_fin = r.cj_fin; toast('CJ branché : Sami et Inès voient les vrais prix', 'ok'); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'pouls') {
      try { const r = await agir('cle_pouls', { cle: f.cle.value }); S.d.moi.pouls = true; S.d.moi.pouls_fin = r.pouls_fin; toast('ScrapeCreators branché' + (r.credits != null ? ' : ' + r.credits + ' crédits' : '') + '. Le prochain radar sera mesuré sur 30 jours.', 'ok'); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'sav-envoyer' || t === 'sav-consigne') {
      const fid = Number(f.dataset.fil), bt = $('button[type="submit"]', f);
      bt.disabled = true;
      try {
        let d;
        if (t === 'sav-envoyer') { d = await agir('sav_envoyer', { fil: fid, sujet: f.sujet.value, texte: f.texte.value }); toast('Réponse envoyée', 'ok'); }
        else { bt.textContent = 'Alma écrit…'; d = await agir('sav_preparer', { fil: fid, consigne: f.consigne.value.trim() || null }); }
        S.saleFil = false;
        if (S.filOuvert === fid) { S.fil = d; majFil(d.fil); rendreFils(); }
        charger().then(majCoquille).catch(() => null);
      } catch (x) { toast(x.message, 'ko'); bt.disabled = false; if (t === 'sav-consigne') bt.textContent = 'Refaire la réponse'; }
      return;
    }
    if (t === 'uploadpost') {
      const bt = $('button[type="submit"]', f); bt.disabled = true;
      try { const r = await agir('cle_uploadpost', { cle: f.cle.value }); S.d.moi.uploadpost = true; S.d.moi.uploadpost_fin = r.uploadpost_fin; toast('upload-post branché : ' + r.profils.length + ' profil(s). Choisis celui de chaque boutique dans son onglet Réseaux.', 'ok'); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); bt.disabled = false; }
      return;
    }
    if (t === 'rx-profil') {
      const nom = f.nom.value.trim();
      if (!nom || !S.b) return;
      try { await agir('reseaux_creer_profil', { nom }); S.sale = false; await rxRegler({ profil: nom }, 'Profil créé : relie maintenant tes comptes'); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'woopsocial') {
      const bt = $('button[type="submit"]', f); bt.disabled = true;
      try {
        const r = await agir('cle_woopsocial', { cle: f.cle.value });
        S.d.moi.woopsocial = true; S.d.moi.woopsocial_fin = r.woopsocial_fin;
        toast('WoopSocial branché : ' + r.comptes + ' compte' + (r.comptes > 1 ? 's' : '') + ' déjà relié' + (r.comptes > 1 ? 's' : '') + '. La suite se passe dans l\'onglet Réseaux de ta boutique.', 'ok'); rendreVue();
      } catch (x) { toast(x.message, 'ko'); bt.disabled = false; }
      return;
    }
    // un nouveau profil chez WoopSocial (un « projet » chez eux), choisi aussitôt pour cette boutique
    if (t === 'rx-projet') {
      const nom = f.nom.value.trim() || f.nom.placeholder;
      if (!nom || !S.b) return;
      const bt = $('button[type="submit"]', f); bt.disabled = true;
      try { const r = await agir('reseaux_creer_profil', { service: 'woopsocial', nom }); S.sale = false; await rxRegler({ projet: r.cree }, 'Profil créé : relie maintenant tes comptes'); }
      catch (x) { toast(x.message, 'ko'); bt.disabled = false; }
      return;
    }
    if (t === 'rx-texte') {
      if (!S.b) return;
      const liste = (v) => String(v || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
      const texte = f.dataset.reseau === 'youtube' ? { titre: f.titre.value, description: f.description.value, tags: liste(f.tags.value) } : { texte: f.texte.value, hashtags: liste(f.hashtags.value) };
      try { const r = await agir('reseaux_corriger', { id: S.b.id, cle: f.dataset.cle, reseau: f.dataset.reseau, texte }); S.rxEdition = null; S.sale = false; appliquer(r.boutique); toast('Texte enregistré', 'ok'); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'budget') {
      try { const r = await agir('budget', { budget_jour: Number(f.budget_jour.value) }); S.d.moi.budget_jour = r.budget_jour; toast('Budget du jour : ' + usd(r.budget_jour), 'ok'); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
  });
  document.addEventListener('pointermove', (e) => { if (S.vue !== 'pilotage') return; const col = e.target.closest && e.target.closest('.pi-colonne'); if (col) bullePilotage(col); else if (!e.target.closest || !e.target.closest('.pi-bulle')) bullePilotage(null); });
  document.addEventListener('focusin', (e) => { const col = e.target.closest && e.target.closest('.pi-colonne'); if (col) bullePilotage(col); });
  document.addEventListener('focusout', (e) => { if (e.target.closest && e.target.closest('.pi-colonne')) bullePilotage(null); });
  let piRedim = null;
  window.addEventListener('resize', () => { if (S.vue !== 'pilotage' || !S.pi) return; clearTimeout(piRedim); piRedim = setTimeout(() => { const z = $('#pi-graphe'); if (z && S.pi.bilan.total.commandes) dessinerSerie(z, serieAffichee(S.pi.bilan)); }, 150); });
  document.addEventListener('input', (e) => {
    if (e.target.closest('.fil-reponse, .fil-consigne')) S.saleFil = true;
    if (e.target.closest('.rec-form')) { const c = e.target.closest('.champ'), cpt = c && $('.compteur', c); if (cpt && e.target.maxLength > 0) cpt.textContent = e.target.value.length + '/' + e.target.maxLength; return; }
    const p = e.target.closest('#panneau');
    if (p && e.target.closest('form, .photos, .formulaire') && !e.target.closest('[data-sans-sale]')) {
      marquerSale();
      const c = e.target.closest('.champ'), cpt = c && $('.compteur', c);
      if (cpt && e.target.maxLength > 0) cpt.textContent = e.target.value.length + '/' + e.target.maxLength;
      if (S.onglet === 'produit') majCalculsProduit();
      if (S.onglet === 'design') {
        const f = $('[data-form="design"]');
        if (e.target.name === 'accent') f.accent_texte.value = e.target.value;
        if (e.target.name === 'accent_texte' && /^#[0-9a-f]{6}$/i.test(e.target.value)) f.accent.value = e.target.value;
        if (e.target.name === 'direction') $$('.direction', f).forEach((d) => d.classList.toggle('choisie', $('input', d).checked));
      }
    }
  });
  function compterAssort() {
    const cs = $$('[data-assort]'), n = cs.filter((x) => x.checked).length, z = $('[data-assort-compte]'), bt = $('[data-action="maison-valider"]');
    cs.forEach((x) => x.closest('.assort').classList.toggle('coche', x.checked));
    const dp = (S.b && S.b.maison && S.b.maison.devis_produit) || 0;
    if (z) z.textContent = n + ' produit' + (n > 1 ? 's' : '') + ' coché' + (n > 1 ? 's' : '') + (dp && n ? ' : environ ' + dollars(n * dp) + ' de Claude pour les fabriquer (fiche, offre, SEO, textes, relecture) ; les photos et la 3D se lancent à part, sur ton clic' : '');
    if (bt) { bt.disabled = !n; bt.textContent = n ? 'Valider l\'assortiment (' + n + ' produit' + (n > 1 ? 's' : '') + ')' : 'Coche au moins un produit'; }
  }
  document.addEventListener('change', async (e) => {
    if (e.target.matches('[data-assort]')) { compterAssort(); return; }
    if (e.target.matches('[data-import-zip]')) { const f = e.target.files && e.target.files[0]; if (f) importerZip(f); return; }
    if (e.target.matches('[data-rec-change]')) { majBrouillonRec(e.target.form); return; }
    if (e.target.matches('[data-rec-raison]')) { e.target.dataset.main = '1'; return; }
    // la personne responsable dans l'Union ne se demande que pour un fabricant établi ailleurs
    if (e.target.matches('input[name="sec_hors_ue"]')) { const z = $('[data-sec-resp]'); if (z) z.hidden = !e.target.checked; }
    if (e.target.matches('[data-videos-auto]')) {
      try { const r = await agir('videos_auto', { actif: e.target.checked }); S.d.moi.videos_auto = r.videos_auto; toast(r.videos_auto ? 'Kenza préparera les pubs sans attendre' : 'Kenza attendra ton accord', 'ok'); }
      catch (x) { e.target.checked = !e.target.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-av-demande]')) {
      const t0 = e.target;
      if (t0.checked && !(await confirmer('Demander un avis après chaque livraison ?', 'Cinq jours après la livraison, chaque client reçoit un email, entre 9 h et 19 h, avec son lien personnel pour noter son achat. Un seul email par commande, jamais de relance, aucune contrepartie. Les avis paraissent sur la boutique dès leur dépôt, bons ou moins bons.', 'Allumer'))) { t0.checked = false; return; }
      try { const r = await agir('avis_demande', { actif: t0.checked }); if (S.avis && S.avis.d) S.avis.d.demande = r.demande; toast(r.demande ? 'Les clients recevront leur lien d\'avis après la livraison' : 'Plus de demande d\'avis par email', 'ok'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-av-motif]')) {
      const t0 = e.target, motif = t0.value, idA = Number(t0.dataset.avMotif), x0 = (((S.avis || {}).d || {}).liste || []).find((y) => y.id === idA);
      if (!motif || !x0) return;
      const suppr = motif === '__supprimer', libelle = suppr ? 'suppression demandée par son auteur' : S.avis.d.motifs[motif];
      const oui = await confirmer(suppr ? 'Supprimer cet avis ?' : x0.statut === 'publie' ? 'Retirer cet avis de la boutique ?' : 'Refuser cet avis ?', suppr ? 'L\'avis de ' + (x0.auteur || 'ce client') + ' est retiré de la boutique et son texte effacé. À faire seulement si son auteur te l\'a demandé.' : 'Motif : ' + libelle + '. ' + (x0.auteur || 'Le client') + ' reçoit un email qui lui dit ce motif, et peut corriger son avis. Un avis ne se retire jamais parce qu\'il est négatif.', suppr ? 'Supprimer' : x0.statut === 'publie' ? 'Retirer l\'avis' : 'Refuser l\'avis', true);
      if (!oui) { t0.value = ''; return; }
      return agirAvis('avis_moderer', suppr ? { avis: idA, action: 'supprimer' } : { avis: idA, action: 'refuser', motif }, (r) => suppr ? 'Avis supprimé' : 'Avis non publié' + (r.email ? ' · email à son auteur : ' + r.email : ''));
    }
    if (e.target.matches('[data-pi-retard]')) {
      const t0 = e.target;
      if (t0.checked && !(await confirmer('Prévenir seul les clients en retard ?', 'Dès qu\'une commande dépasse d\'un jour la date promise par la boutique, son client reçoit un email, entre 9 h et 19 h : la date promise, où en est le colis, et la possibilité de te demander l\'annulation et le remboursement. Un seul email par commande. Tu gardes la main sur la suite : c\'est toi qui réponds et qui rembourses.', 'Allumer'))) { t0.checked = false; return; }
      try { const r = await agir('retard_auto', { actif: t0.checked }); if (S.pi) S.pi.retard_auto = r.retard_auto; toast(r.retard_auto ? 'Les clients en retard seront prévenus sans attendre ton clic' : 'Tu préviens toi-même les clients en retard', 'ok'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-pi-point]')) {
      const t0 = e.target;
      try { const r = await agir('pilotage_point', { actif: t0.checked }); if (S.pi) S.pi.point_matin = r.point_matin; toast(r.point_matin ? 'Tu recevras le point du matin (les jours où il y a quelque chose à dire)' : 'Plus de point du matin', 'ok'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-ap-reglage]')) {
      const t0 = e.target;
      try { await apRegler({ [t0.dataset.apReglage]: t0.value }, t0.dataset.apReglage === 'depuis' ? 'Départ : ' + paysFr(t0.value) : 'TVA d\'import réglée'); }
      catch (x) { toast(x.message, 'ko'); majPanneau(); }
      return;
    }
    if (e.target.matches('[data-ap-ruptures]')) {
      const t0 = e.target;
      try { await apRegler({ bloquer_ruptures: t0.checked }, t0.checked ? 'Une variante en rupture ne se paie plus' : 'Les variantes en rupture se vendent quand même'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-ap-retour]')) {
      const t0 = e.target;
      try { await apRegler({ alerte_retour: t0.checked }, t0.checked ? 'La boutique propose d\'être prévenu du retour en stock' : 'La boutique ne le propose plus'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-ap-auto]')) {
      const t0 = e.target, a0 = S.b.appro;
      if (t0.checked && !(await confirmer('Laisser Sami commander et payer seul ?', 'Chaque commande payée par un client sera créée chez CJ et payée avec le solde de ton compte CJ, sans ton clic, jusqu\'à ' + usd2(a0.plafond_usd) + ' par commande et ' + usd2(a0.plafond_jour_usd) + ' par jour. Au-dessus, ou si le solde ne suffit pas, la commande t\'attend et tu reçois un email.', 'Allumer'))) { t0.checked = false; return; }
      try { await apRegler({ auto: t0.checked }, t0.checked ? 'Sami commande et paie seul, sous tes plafonds' : 'Sami prépare, tu paies'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-sav-prevenir]')) {
      const t0 = e.target;
      try { const r = await agir('sav_prevenir', { actif: t0.checked }); if (S.sav) S.sav.prevenir = r.prevenir; toast(r.prevenir ? 'Tu seras prévenu par email' : 'Plus d\'email : les messages t\'attendent ici', 'ok'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    if (e.target.matches('[data-sav-auto]')) {
      const t0 = e.target;
      if (t0.checked && !(await confirmer('Laisser Alma répondre seule ?', 'Seulement aux questions simples (où est ma commande, question avant achat), quand sa réponse ne contient que des faits vérifiés : aucun remboursement, aucun geste, aucun lien étranger. Ses emails disent qu\'ils viennent d\'une IA. Trois réponses au plus par client et par jour ; tout le reste t\'attend.', 'Allumer'))) { t0.checked = false; return; }
      try { const r = await agir('sav_auto', { actif: t0.checked }); if (S.sav) S.sav.auto = r.auto; toast(r.auto ? 'Alma répondra seule aux questions simples' : 'Alma prépare, tu envoies', 'ok'); }
      catch (x) { t0.checked = !t0.checked; toast(x.message, 'ko'); }
      return;
    }
    const t = e.target;
    if (t.matches('[data-rx-profil]')) return rxRegler({ profil: t.value || null }, t.value ? 'Profil choisi' : null);
    if (t.matches('[data-rx-projet]')) return rxRegler({ projet: t.value || null }, t.value ? 'Profil choisi' : null);
    if (t.matches('[data-rx-compte]')) return rxRegler({ comptes: { [t.dataset.rxCompte]: t.value || null } }, t.value ? 'Compte choisi' : null);
    if (t.matches('[data-rx-reseau]')) { const zone = t.closest('.rx-reseaux'); return rxRegler({ plateformes: $$('[data-rx-reseau]', zone).filter((x) => x.checked).map((x) => x.dataset.rxReseau) }); }
    if (t.matches('[data-rx-page]')) { const o = t.selectedOptions[0]; return rxRegler({ page_facebook: t.value ? { id: t.value, nom: o ? o.dataset.nom : '' } : null }, t.value ? 'Page choisie' : null); }
    if (t.matches('[data-rx-heure]')) return rxRegler({ heure: Number(t.value) }, 'Heure de publication : ' + t.value + ' h');
    if (t.matches('[data-rx-ia]')) return rxRegler({ etiquette_ia: t.checked });
    if (t.matches('[data-rx-auto]')) {
      if (t.checked && !(await confirmer('Laisser Yann programmer tout seul ?', 'À chaque nouvelle série de pubs montée, Yann écrira ses textes et programmera une pub par jour sur tes réseaux, sans attendre ton clic. Tu pourras toujours annuler une publication avant son heure, et éteindre ce mode ici.', 'Allumer le mode automatique'))) { t.checked = false; return; }
      return rxRegler({ auto: t.checked }, t.checked ? 'Mode automatique allumé' : 'Mode automatique éteint');
    }
    if (t.matches('[data-droits-videos]')) { S.droitsVideos = t.checked; majPanneau(); return; }
    if (t.matches('[data-videos]')) { const f = Array.from(t.files || []); t.value = ''; deposerVideos(f); return; }
    if (t.matches('[data-fichiers]')) { ajouterFichiers(t.files); t.value = ''; return; }
    if (t.matches('[data-ajout-photos]')) {
      const fichiers = Array.from(t.files || []); t.value = '';
      if (!fichiers.length || !S.b) return;
      toast('Envoi de ' + fichiers.length + ' photo(s)…');
      try { const r = await envoyerPhotos(S.b.id, fichiers); if (r) { S.b = null; appliquer(r.boutique, true); toast(r.ajoutees + ' photo(s) ajoutée(s)', 'ok'); } }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t.matches('[data-page]')) { S.apercu.page = t.value; majApercu(); return; }
    if (t.matches('[data-action="ventes"]')) {
      const ouvrir = t.checked;
      if (ouvrir && !(await confirmer('Ouvrir les ventes ?', 'Le bouton « Ajouter au panier » ouvre le paiement Stripe' + (S.d.stripe.mode === 'test' ? ' (mode test : rien n\'est débité)' : ', avec de vrais paiements') + '. Tu pourras refermer à tout moment.', 'Ouvrir les ventes'))) { t.checked = false; return; }
      try { const r = await agir('ventes', { id: S.b.id, ouvrir }); S.b = null; appliquer(r.boutique, true); toast((ouvrir ? 'Ventes ouvertes' : 'Ventes fermées') + (r.publication ? ' · ' + r.publication : ''), 'ok'); if (r.alerte) toast(r.alerte); demarrerSuivi(); }
      catch (x) { t.checked = !ouvrir; toast(x.message, 'ko'); }
    }
  });
  document.addEventListener('click', async (e) => {
    const onglet = e.target.closest('[data-onglet]');
    if (onglet) {
      if (S.sale && !(await confirmer('Quitter sans enregistrer ?', 'Tes modifications de cet onglet seront perdues.', 'Quitter'))) return;
      S.onglet = onglet.dataset.onglet; majOnglets(); majPanneau(); return;
    }
    const app = e.target.closest('[data-appareil]');
    if (app && app.tagName === 'BUTTON') { S.apercu.appareil = app.dataset.appareil; majApercu(); setTimeout(ajusterApercu, 20); return; }
    const ligne = e.target.closest('tr[data-commande]');
    if (ligne) { if (S.vue === 'commandes') ouvrirCommande(Number(ligne.dataset.commande)); else { S.cmdOuvrir = Number(ligne.dataset.commande); location.hash = '#/commandes'; } return; }
    const a = e.target.closest('[data-action]');
    if (!a) return;
    const act = a.dataset.action;
    if (act === 'ventes') return;
    if (act === 'retractation-statut') return agirRetractation(Number(a.dataset.id), { statut: a.dataset.statut }, a);
    if (act === 'retractation-accuse') return agirRetractation(Number(a.dataset.id), { renvoyer: true }, a);
    if (act === 'voir-commande') { const id = Number(a.dataset.id); if (S.vue === 'commandes') ouvrirCommande(id); else { S.cmdOuvrir = id; location.hash = '#/commandes'; } return; }
    if (act === 'deconnexion') { try { await agir('deconnexion'); } catch (x) { /* déjà sortie */ } arreterPompe(); S.etat = { connecte: false }; S.d = null; location.hash = ''; rendre(); return; }
    if (act === 'retirer-photo') { const i = Number(a.dataset.i); const p = S.photos.splice(i, 1)[0]; if (p) URL.revokeObjectURL(p.url); $('[data-vignettes]').innerHTML = vignettesDepot(); return; }
    if (act === 'recharger') { S.apercu.signature = null; majApercu(true); return; }
    if (act === 'trio-lancer') {
      if (!(await confirmer('Lancer la maison « ' + a.dataset.secteur + ' » ?', 'Nils compose son assortiment en partant de ces produits, puis tu valides ceux que tu gardes. Quelques centimes sur ta clé Claude ; rien n\'est acheté.', 'Lancer'))) return;
      a.disabled = true;
      try { const r = await agir('trio_lancer', { gamme: a.dataset.gamme }); S.trio = undefined; S.trioCharge = false; S.onglet = 'maison'; await charger(); majCoquille(); location.hash = '#/b/' + r.boutique.id; }
      catch (x) { a.disabled = false; toast(x.message, 'ko'); }
      return;
    }
    if (act === 'annuler-edition') { S.sale = false; majPanneau(); return; }
    if (act === 'sauver-textes') return enregistrerTextes();
    if (act === 'sauver-produit') return enregistrerProduit();
    if (act === 'sauver-design') return enregistrerDesign();
    if (act === 'sauver-photos') return enregistrerPhotos();
    if (act === 'sauver-vente') return enregistrerVente();
    if (act === 'photo-haut' || act === 'photo-bas') {
      const li = a.closest('.photo'), l = li.parentNode;
      if (act === 'photo-haut' && li.previousElementSibling) l.insertBefore(li, li.previousElementSibling);
      if (act === 'photo-bas' && li.nextElementSibling) l.insertBefore(li.nextElementSibling, li);
      $$('.photo', l).forEach((x, k, t) => { $('[data-action="photo-haut"]', x).disabled = k === 0; $('[data-action="photo-bas"]', x).disabled = k === t.length - 1; });
      marquerSale(); return;
    }
    if (act === 'fermer-tiroir') { const t = $('#tiroir'); if (t) t.hidden = true; return; }
    if (act === 'pi-tout') { S.piTout = true; return rendrePilotage(); }
    if (act === 'pi-action') {
      const al = ((S.pi || {}).alertes || []).find((x) => x.cle === a.dataset.cle), ac = al && al.action;
      if (ac && ac.op === 'retard_prevenir') return prevenirRetardUi(ac.commandes, a, chargerPilotage);
      return;
    }
    if (act === 'retard-prevenir') return prevenirRetardUi([Number(a.dataset.id)], a, chargerCommandes);
    if (act === 'av-publier') return agirAvis('avis_moderer', { avis: Number(a.dataset.id), action: 'publier' }, 'Avis publié : il apparaît sur la boutique dans quelques minutes');
    if (act === 'rb-lire') return agirAppro('remboursement_lire', { commande: Number(a.dataset.id) }, a);
    if (act === 'releve-lire') return agirAppro('releve_lire', { commande: Number(a.dataset.id) }, a);
    if (act === 'copier-preuves') {
      const pre = a.closest('.retard-bloc') && $('[data-preuves]', a.closest('.retard-bloc'));
      if (!pre) return;
      try { await navigator.clipboard.writeText(pre.textContent); toast('Preuves copiées : colle-les dans la réponse au litige, chez Stripe', 'ok'); }
      catch (x) { const sel = window.getSelection(), r = document.createRange(); r.selectNodeContents(pre); sel.removeAllRanges(); sel.addRange(r); toast('Sélectionnées : copie-les avec Ctrl + C', 'ok'); }
      return;
    }
    if (act === 'registres-annee') { a.disabled = true; return chargerRegistres(Number(a.dataset.annee)); }
    if (act === 'copier-fournisseur') { const z = $('[data-msg-fournisseur]'); try { await navigator.clipboard.writeText(z.textContent); toast('Message copié', 'ok'); } catch (x) { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(z); sel.removeAllRanges(); sel.addRange(rg); toast('Sélectionné : copie-le avec Ctrl+C', 'ok'); } return; }
    // depuis l'onglet Réseaux d'une boutique : aller brancher le service, dans les Réglages du Comptoir
    if (act === 'rx-brancher') {
      location.hash = '#/reglages';
      let n = 0;
      const attendre = setInterval(() => {
        const z = document.getElementById('rg-reseaux');
        if (!z && ++n < 40) return;
        clearInterval(attendre);
        if (z) { z.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); const champ = z.querySelector('input'); if (champ) champ.focus({ preventScroll: true }); }
      }, 150);
      return;
    }
    // « Prêt à vendre ? » : aller au réglage (une section de la page, une boutique et son onglet, le Pilotage)
    if (act === 'pret-aller') {
      const d = a.dataset, viser = (id) => { const z = id && document.getElementById(id); if (z) { z.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); const champ = z.querySelector('input, select, button'); if (champ) champ.focus({ preventScroll: true }); } };
      if (d.vue === 'reglages') return viser(d.ancre);
      if (d.vue === 'boutique') { if (d.onglet) S.onglet = d.onglet; location.hash = '#/b/' + d.id; return; }
      location.hash = '#/' + d.vue;
      if (d.ancre) { let n = 0; const attendre = setInterval(() => { if (document.getElementById(d.ancre) || ++n > 40) { clearInterval(attendre); viser(d.ancre); } }, 150); }
      return;
    }
    if (act === 'pi-jours') { S.piJours = Number(a.dataset.jours); $$('.pi-periode').forEach((x) => x.setAttribute('aria-pressed', String(x === a))); return chargerPilotage(); }
    if (act === 'exporter') return exporterBoutique(S.b.id, a);
    if (act === 'import-choisir') { if (S.importEnCours) return toast('Un import est déjà en cours.', 'ko'); const i = $('[data-import-zip]'); if (i) i.click(); return; }
    if (act === 'import-fin') {
      a.disabled = true;
      try { const f = await terminerImport(S.b.id, null); appliquer(f.boutique, true); montrerImport(f.diff); } catch (x) { toast(x.message, 'ko'); a.disabled = false; }
      return;
    }
    if (act === 'rec-preparer') {
      const id = Number(a.dataset.id);
      a.disabled = true; a.textContent = 'Sami lit la commande chez CJ…';
      try { const r = await agir('reclamation_preparer', { commande: id }); S.recPrep = { commande: id, options: r.options }; ouvrirCommande(id); }
      catch (x) { toast(x.message, 'ko'); if (a.isConnected) { a.disabled = false; a.textContent = 'Signaler un problème au fournisseur'; } }
      return;
    }
    if (act === 'rec-fermer') { S.recPrep = null; return ouvrirCommande(Number(a.dataset.id)); }
    if (act === 'rec-adopter') { const d = await agirAppro('reclamation_ouvrir', { commande: Number(a.dataset.id), adopter: true }, a); if (d && d.ok) { S.recPrep = null; ouvrirCommande(Number(a.dataset.id)); } return; }
    if (act === 'rec-annuler') {
      if (!(await confirmer('Annuler la réclamation ?', 'CJ la ferme et ne la traite plus. Tu pourras en ouvrir une autre tant que CJ accepte encore les réclamations sur cette commande.', 'Annuler la réclamation', true))) return;
      return agirAppro('reclamation_annuler', { commande: Number(a.dataset.id) }, a);
    }
    if (act === 'copier-bloc') {
      const z = document.getElementById(a.dataset.cible);
      if (!z) return;
      try { await navigator.clipboard.writeText(z.textContent); toast('Message copié', 'ok'); }
      catch (x) { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents(z); sel.removeAllRanges(); sel.addRange(rg); toast('Sélectionné : copie-le avec Ctrl+C', 'ok'); }
      return;
    }
    if (act === 'ech-commander') {
      const dv = S.echDevis && S.echDevis.id === S.b.id ? S.echDevis.devis : null;
      if (!dv) return;
      if (!(await confirmer('Commander l\'échantillon chez CJ ?', dv.quantite + ' × ' + dv.variante + ', livré à ' + dv.adresse.nom + ', ' + dv.adresse.ville + '. La commande se crée chez CJ sans rien payer : tu vois ensuite le montant exact, puis tu paies d\'un clic.', 'Créer la commande'))) return;
      const r = await agirEch('echantillon_commander', { vid: dv.vid, quantite: dv.quantite, adresse: dv.adresse, total_usd: dv.total_usd }, a, null);
      if (r) { S.echDevis = null; majPanneau(); const x = ((r.boutique.appro || {}).relations || {}).echantillons || []; toast(x[0] && x[0].etat === 'a_payer' ? 'Commande créée chez CJ : vérifie le montant, puis paie' : 'Commande créée chez CJ', 'ok'); }
      return;
    }
    if (act === 'ech-payer') {
      const montant = Number(a.dataset.montant);
      if (!(await confirmer('Payer ' + usd2(montant) + ' à CJ ?', 'Le montant est débité du solde de ton compte CJ et l\'échantillon part en préparation. Un échantillon payé ne s\'annule plus d\'ici.', 'Payer ' + usd2(montant)))) return;
      return agirEch('echantillon_payer', { echantillon: Number(a.dataset.ech), montant_usd: montant }, a, 'Échantillon payé chez CJ : Sami suit le colis');
    }
    if (act === 'ech') {
      const op = a.dataset.op;
      if (op === 'echantillon_annuler' && !(await confirmer('Annuler cet échantillon ?', 'La commande pas encore payée est supprimée chez CJ. Rien n\'a été débité.', 'Annuler l\'échantillon', true))) return;
      return agirEch(op, { echantillon: Number(a.dataset.ech) }, a, { echantillon_annuler: 'Échantillon annulé', echantillon_reprendre: 'Commande reprise chez CJ', echantillon_suivre: 'Relu chez CJ' }[op]);
    }
    if (act === 'appro') return agirAppro(a.dataset.op, Object.assign({ commande: Number(a.dataset.id) }, a.dataset.quoi ? { quoi: a.dataset.quoi } : {}), a);
    if (act === 'appro-payer') {
      const montant = Number(a.dataset.montant);
      if (!a.dataset.bac && !(await confirmer('Payer ' + usd2(montant) + ' à CJ ?', 'Le montant est débité du solde de ton compte CJ, et la commande part en préparation chez le fournisseur. Une commande payée ne s\'annule plus d\'ici.', 'Payer ' + usd2(montant)))) return;
      return agirAppro('appro_payer', { commande: Number(a.dataset.id), montant_usd: montant }, a);
    }
    if (act === 'appro-transport') {
      const cmd = (S.commandes || []).find((x) => x.id === Number(a.dataset.id));
      if (!cmd) return;
      try { await agir('appro_regler', { id: cmd.boutique_id, reglage: { logistique: a.dataset.nom } }); } catch (x) { return toast(x.message, 'ko'); }
      return agirAppro('appro_preparer', { commande: cmd.id }, a);
    }
    if (act === 'ap-lier' || act === 'ap-delier' || act === 'ap-desepingler' || act === 'ap-solde') {
      try {
        if (act === 'ap-solde') { a.disabled = true; const r = await agir('appro_solde'); S.apSolde = r.solde.usd; majPanneau(); return; }
        if (act === 'ap-desepingler') return await apRegler({ logistique: null }, 'Transport : le moins cher');
        if (act === 'ap-delier' && !(await confirmer('Délier cette fiche ?', 'Sami ne préparera plus les commandes de cette boutique chez CJ tant qu\'elle n\'est pas reliée de nouveau. Les commandes déjà passées ne changent pas.', 'Délier'))) return;
        a.disabled = true;
        if (act === 'ap-lier') a.textContent = 'Sami relie la fiche…';
        const r = await agir(act === 'ap-lier' ? 'appro_lier' : 'appro_delier', { id: S.b.id, pid: a.dataset.pid });
        S.apFiches = null; S.sale = false; appliquer(r.boutique); majOnglets(); toast(act === 'ap-lier' ? 'Fiche reliée : vérifie la correspondance des variantes' : 'Fiche déliée', 'ok');
      } catch (x) { toast(x.message, 'ko'); if (a.isConnected) a.disabled = false; }
      return;
    }
    if (act === 'visite-lancer') {
      const avant = a.textContent;
      a.disabled = true; a.textContent = 'Rose visite la boutique…';
      try {
        const r = await agir('visite_lancer', { id: S.b.id });
        const vs = (r.boutique || {}).visite || {};
        if (!S.sale) { appliquer(r.boutique); majPanneau(); } else S.b.visite = vs;
        toast(vs.etat === 'ok' ? 'Visite faite : tout va bien' : vs.etat === 'panne' ? 'Visite faite : une panne' : 'Visite faite : des points à regarder' + (r.repare ? ' (la boutique se republie)' : ''), vs.etat === 'panne' ? 'ko' : 'ok');
      } catch (x) { toast(x.message, 'ko'); }
      if (a.isConnected) { a.disabled = false; a.textContent = avant; }
      return;
    }
    if (act === 'fil-ouvrir') return ouvrirFil(Number(a.dataset.id));
    if (act === 'fil-statut') {
      try { await agir('message', { message: Number(a.dataset.id), statut: a.dataset.statut }); S.filOuvert = null; S.fil = null; S.saleFil = false; await chargerMessages(); charger().then(majCoquille).catch(() => null); toast(a.dataset.statut === 'clos' ? 'Conversation classée' : 'Conversation rouverte', 'ok'); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (act === 'fil-copier' || act === 'fil-mailto') {
      const f = a.closest('form'), texte = f.texte.value + (S.fil ? S.fil.signature || '' : '');
      if (act === 'fil-mailto') { a.href = 'mailto:' + S.fil.fil.email + '?subject=' + encodeURIComponent(f.sujet.value) + '&body=' + encodeURIComponent(texte); return; }
      try { await navigator.clipboard.writeText(texte); toast('Réponse copiée', 'ok'); } catch (x) { toast('Copie impossible : sélectionne le texte.', 'ko'); }
      return;
    }
    if (act === 'message-clos' || act === 'repondre') { agir('message', { message: Number(a.dataset.id), statut: act === 'repondre' ? 'repondu' : 'clos' }).then(() => { if (act === 'message-clos') chargerMessages(); charger().then(majCoquille); }).catch((x) => toast(x.message, 'ko')); return; }
    if (act === 'stripe-retirer') { try { const r = await agir('cle_stripe_supprimer'); S.d.stripe = r.stripe; majCoquille(); rendreVue(); } catch (x) { toast(x.message, 'ko'); } return; }
    if (act === 'cj-retirer') { try { await agir('cle_cj_supprimer'); S.d.moi.cj = false; rendreVue(); } catch (x) { toast(x.message, 'ko'); } return; }
    if (act === 'pouls-retirer') { try { await agir('cle_pouls_supprimer'); S.d.moi.pouls = false; rendreVue(); } catch (x) { toast(x.message, 'ko'); } return; }
    if (act === 'woopsocial-retirer') {
      if (!(await confirmer('Débrancher WoopSocial ?', 'Yann ne pourra plus publier par WoopSocial, ni relever les chiffres des publications sorties par lui. Tes comptes restent reliés chez WoopSocial.', 'Débrancher', true))) return;
      try { await agir('cle_woopsocial_supprimer'); S.d.moi.woopsocial = false; toast('WoopSocial débranché', 'ok'); rendreVue(); } catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (act === 'uploadpost-retirer') {
      if (!(await confirmer('Débrancher upload-post ?', 'Yann ne pourra plus publier sur tes réseaux, ni relever les chiffres des publications déjà sorties. Le studio vidéo utilise la même clé : il sera débranché aussi.', 'Débrancher', true))) return;
      try { await agir('cle_uploadpost_supprimer'); S.d.moi.uploadpost = false; toast('upload-post débranché', 'ok'); rendreVue(); } catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (act === 'fermer-dossier') { fermerDossier(); return; }
    if (act === 'imprimer-dossier') { const f = $('.dossier-voile iframe'); if (f && f.contentWindow) f.contentWindow.print(); return; }
    if (act === 'copier') { try { await navigator.clipboard.writeText(a.dataset.texte); toast('Copié', 'ok'); } catch (x) { toast('Copie impossible : sélectionne le texte.', 'ko'); } return; }
    if (act === 'radar-lancer' || act === 'radar-relancer' || act === 'radar-supprimer' || act === 'radar-cj') return actionRadar(act, a);
    const b = S.b;
    if (!b) return;
    try {
      if (act === 'ouvrir-dossier') return ouvrirDossier(b);
      if (act === 'videos-tourner') {
        const dv = b.videos.devis || {};
        if (!(await confirmer('Préparer les ' + b.videos.plan.pubs.length + ' pubs ?', 'Environ ' + dollars(dv.total) + ' sur ton budget IA du jour (fal) pour les voix et la musique ; ce qui ne sert pas est rendu. Les images sont celles du vrai produit (plans 3D et vraies photos). Compte 5 à 15 minutes, montage compris.', 'Préparer'))) return;
        a.disabled = true;
        const r = await agir('videos_tourner', { id: b.id });
        appliquer(r.boutique); toast('Kenza prépare les pubs', 'ok'); return;
      }
      if (act === 'rx-editer') { S.rxEdition = a.dataset.cle; majPanneau(); const f = $('form[data-form="rx-texte"] textarea, form[data-form="rx-texte"] input'); if (f) f.focus(); return; }
      if (act === 'rx-fermer') { S.rxEdition = null; S.sale = false; majPanneau(); return; }
      if (act === 'rx-heure') return rxRegler({ heure: Number(a.dataset.heure) }, 'Heure de publication : ' + a.dataset.heure + ' h');
      if (act === 'rx-profils') { a.disabled = true; await agir('reseaux_profils', b.reseaux.service === 'woopsocial' ? { service: 'woopsocial' } : { profil: b.reseaux.reglage.profil || '' }); const r = await lire('boutique', { id: b.id }); S.sale = false; S.b = r.boutique; majPanneau(); toast('Profils et comptes relus', 'ok'); return; }
      if (act === 'rx-service') { if (a.dataset.service === b.reseaux.service) return; return rxRegler({ service: a.dataset.service }, 'Cette boutique publie par ' + b.reseaux.noms_services[a.dataset.service]); }
      if (act === 'rx-decocher') return rxRegler({ plateformes: b.reseaux.reglage.plateformes.filter((k) => k !== a.dataset.reseau) });
      // relier un compte chez WoopSocial : la page du réseau s'ouvre ici, puis WoopSocial ramène au Comptoir
      if (act === 'rx-relier') {
        const k = a.dataset.reseau, nom = RX_COURT[k];
        a.disabled = true;
        const r = await agir('reseaux_connecter', { service: 'woopsocial', projet: b.reseaux.reglage.projet, reseau: k });
        a.disabled = false;
        if (!(await confirmer('Relier ton compte ' + nom, 'La page de connexion de ' + nom + ' s\'ouvre : tu t\'y connectes toi-même (la tour ne voit aucun mot de passe), puis tu reviens ici tout seul.' + (k === 'facebook' ? ' Facebook te fait choisir la Page à relier : il ne publie que sur une Page.' : k === 'instagram' ? ' Instagram demande un compte professionnel ou créateur.' : ''), 'Continuer'))) return;
        try { sessionStorage.setItem('cpt_liaison', JSON.stringify({ id: b.id, reseau: k, t: Date.now() })); } catch (x) { /* sans mémoire d'onglet : le retour dira de cliquer « Actualiser » */ }
        location.href = r.url;
        return;
      }
      if (act === 'rx-connecter') {
        a.disabled = true;
        const r = await agir('reseaux_connecter', { profil: b.reseaux.reglage.profil });
        a.disabled = false;
        if (await confirmer('Relier tes comptes', 'La page d\'upload-post s\'ouvre dans un nouvel onglet : tu t\'y connectes toi-même à TikTok, Instagram, YouTube et Facebook (la tour ne voit aucun mot de passe). Reviens ensuite ici et clique « Actualiser ».', 'Ouvrir upload-post')) window.open(r.url, '_blank', 'noopener');
        return;
      }
      if (act === 'rx-ecrire' || act === 'rx-reecrire') {
        if (act === 'rx-reecrire' && !(await confirmer('Faire réécrire les textes de cette pub ?', 'Yann réécrit ses quatre textes (quelques centimes d\'IA). Tes retouches à la main sur cette pub seront remplacées.', 'Réécrire'))) return;
        a.disabled = true; a.textContent = 'Yann écrit…';
        const r = await agir('reseaux_ecrire', act === 'rx-reecrire' ? { id: b.id, refaire: true, cle: a.dataset.cle } : { id: b.id });
        S.sale = false; appliquer(r.boutique); toast(r.ecrites ? 'Textes écrits' : 'Les textes étaient déjà là', 'ok'); return;
      }
      if (act === 'rx-programmer') {
        const rx = b.reseaux, tz = rx.reglage.fuseau;
        const liste = rx.proposition.map((x) => quandFuseau(x.prevu_le, tz) + ' : ' + ((rx.pubs.find((p) => p.cle === x.cle) || {}).nom || 'Pub ' + x.n)).join(' · ');
        if (!(await confirmer('Programmer ' + rx.proposition.length + ' publication(s) ?', 'Elles partiront sur tes comptes (' + rx.reglage.plateformes.map((k) => RX_COURT[k]).join(', ') + '), heure de ' + villeFuseau(tz) + ' : ' + liste + '. Tu peux annuler chacune jusqu\'à son heure.', 'Programmer'))) return;
        a.disabled = true;
        const r = await agir('reseaux_programmer', { id: b.id, tout: true });
        S.sale = false; appliquer(r.boutique); majOnglets(); toast(r.programmees + ' publication(s) programmée(s)', 'ok'); return;
      }
      if (act === 'rx-maintenant') {
        const rx = b.reseaux, p = rx.pubs.find((x) => x.cle === a.dataset.cle);
        if (!p || !(await confirmer('Publier « ' + p.nom + ' » maintenant ?', 'Elle part tout de suite sur ' + p.libres.map((k) => RX_COURT[k]).join(', ') + ', avec les textes affichés. Une publication sortie ne se rattrape que sur le réseau lui-même.', 'Publier maintenant'))) return;
        a.disabled = true;
        const r = await agir('reseaux_programmer', { id: b.id, posts: [{ cle: p.cle, maintenant: true }] });
        S.sale = false; appliquer(r.boutique); toast('C\'est parti : la publication sort dans une à deux minutes', 'ok'); suivreReseaux(); return;
      }
      if (act === 'rx-annuler') {
        if (!(await confirmer('Annuler cette publication ?', 'Elle ne partira pas. La pub redevient libre : tu pourras la reprogrammer.', 'Annuler la publication', true))) return;
        const r = await agir('reseaux_annuler', { id: b.id, post: a.dataset.post });
        S.sale = false; appliquer(r.boutique); majOnglets(); toast('Publication annulée', 'ok'); return;
      }
      if (act === 'rushes-supprimer') {
        if (!(await confirmer('Supprimer cette vidéo ?', 'Ses fichiers sont effacés. Les pubs déjà montées restent ; celles à venir ne pourront plus s\'en servir.', 'Supprimer'))) return;
        const r = await agir('rushes_supprimer', { id: b.id, clip: a.dataset.clip });
        appliquer(r.boutique); toast('Vidéo supprimée', 'ok'); return;
      }
      if (act === 'rushes-relancer') {
        a.disabled = true;
        const r = await agir('rushes_relancer', { id: b.id });
        appliquer(r.boutique); toast('C\'est reparti', 'ok'); suivreRushes(); return;
      }
      if (act === 'plateau-refaire') {
        a.disabled = true;
        const r = await agir('plateau_refaire', { id: b.id });
        appliquer(r.boutique); demarrerSuivi(); toast('Iris prépare les vues', 'ok'); return;
      }
      if (act === 'photos-studio') {
        const s = b.studio_photo || {}, prix = prixStudio(s);
        if (!(await confirmer((s.etat === 'fait' ? 'Refaire' : 'Faire') + ' les photos du studio ?', 'Iris prépare le plan avec les vraies photos, fal fait les images (Nano Banana Pro, 0,15 $ l\'image) et Salomé les contrôle contre les vraies photos. Environ ' + dollars(prix) + ' au plus, sur ton budget IA du jour (plafond de la boutique : ' + dollars(s.plafond || 6) + '). Les images gardées entrent dans la boutique' + (b.statut === 'en_ligne' ? ', republiée à la fin' : '') + ' ; les autres sont écartées.', 'Lancer, environ ' + dollars(prix)))) return;
        a.disabled = true;
        const r = await agir('photos_studio', { id: b.id });
        appliquer(r.boutique); demarrerSuivi(); toast('Iris prépare la prise de vue', 'ok'); return;
      }
      if (act === 'photos-reprendre') {
        const x = b.photos_reprise || {}, n = x.n || 0;
        if (!(await confirmer('Reprendre les photos du fournisseur ?', 'La tour télécharge de nouveau ' + (n > 1 ? 'les ' + n + ' photos' : 'la photo') + ' que la lecture de la fiche n\'a pas pu garder, puis Nils les regarde (environ ' + dollars(x.devis) + ' sur ta clé Claude). Les photos déjà là ne changent pas.', 'Reprendre'))) return;
        a.disabled = true;
        const r = await agir('photos_reprendre', { id: b.id });
        appliquer(r.boutique); demarrerSuivi();
        toast(r.ajoutees ? r.ajoutees + ' photo' + (r.ajoutees > 1 ? 's reprises' : ' reprise') + (r.vues ? ', regardée' + (r.vues > 1 ? 's' : '') + ' par Nils' + (r.texte ? ' (' + r.texte + ' avec du texte : hors de la page)' : '') : '') + (r.ratees ? ' · ' + r.ratees + ' toujours injoignable' + (r.ratees > 1 ? 's' : '') : '') : (r.ratees ? 'Le fournisseur ne répond toujours pas : réessaie plus tard.' : 'Rien de nouveau chez le fournisseur.'), r.ajoutees ? 'ok' : 'ko');
        return;
      }
      if (act === 'photos-relire') {
        const x = b.photos_non_vues || {};
        if (!(await confirmer('Faire regarder ' + (x.n > 1 ? 'ces ' + x.n + ' photos' : 'cette photo') + ' ?', 'Nils regarde chaque photo : une photo couverte de texte ou à la marque d\'un autre vendeur quitte la page. Environ ' + dollars(x.devis) + ' sur ta clé Claude. Rien d\'autre ne change.', 'Faire regarder'))) return;
        a.disabled = true;
        const r = await agir('photos_relire', { id: b.id });
        appliquer(r.boutique); toast(r.vues ? r.vues + ' photo' + (r.vues > 1 ? 's regardées' : ' regardée') + (r.texte ? ', ' + r.texte + ' avec du texte : retirée' + (r.texte > 1 ? 's' : '') + ' des rubriques' : ', toutes propres') : 'Rien à regarder', 'ok'); return;
      }
      if (act === 'photos-reglages') {
        const z = a.closest('.studio-reglages'), s = b.studio_photo || {};
        const auto = $('[data-photos-auto]', z).checked, plafond = Number($('[data-photos-plafond]', z).value);
        const films = $('[data-films-auto]', z).checked, saisons = $('[data-saisons-auto]', z).checked, saisonsMax = Number($('[data-saisons-max]', z).value);
        if ((films && !s.films_auto) || (saisons && !s.saisons_auto)) {
          if (!(await confirmer('Laisser l\'équipe dépenser seule ?', (films && !s.films_auto ? 'Le bandeau et l\'ouverture des boutiques en ligne deviendront des films (environ 1,20 $ le film, deux par décor). ' : '') + (saisons && !s.saisons_auto ? 'Chaque saison, Iris fera le décor quelques jours avant (environ ' + dollars(s.devis_saison || 1.5) + ' par boutique et par décor). ' : '') + 'Le tout sur ton budget IA du jour, et jamais plus de ' + dollars(saisonsMax || 25) + ' par mois.', 'Laisser faire'))) return;
        }
        if (auto && !s.auto && !(await confirmer('Laisser Iris faire les photos seule ?', 'Pendant la fabrication de chaque nouvelle boutique, le studio photo se lancera sans attendre ton clic : environ ' + dollars(Math.min(plafond || 6, Number(s.devis_defaut) || 3.45)) + ' au plus par boutique, sur ton budget IA du jour. Les boutiques déjà faites ne bougent pas.', 'Allumer'))) return;
        a.disabled = true;
        await agir('photos_reglages', { id: b.id, auto, plafond, films, saisons, saisons_max: saisonsMax });
        const r = await lire('boutique', { id: b.id });
        appliquer(r.boutique); toast('Réglages du studio photo enregistrés', 'ok'); return;
      }
      if (act === 'films-demander') {
        const f = b.films || {}, un = !!a.dataset.sha, prix = un ? f.prix : f.devis;
        if (!(await confirmer(un ? 'Relancer ce film ?' : 'Animer ' + ((f.a_filmer || []).length > 1 ? 'ces scènes' : 'cette scène') + ' ?', 'fal fait un film de ' + (f.duree || 5) + ' secondes en boucle à partir de chaque photo (' + (f.modele || 'Kling') + '), Salomé le contrôle contre la photo. Environ ' + dollars(prix) + ' sur ton budget IA du jour. Un film où le produit change est écarté : la photo reste.', 'Animer'))) return;
        a.disabled = true;
        const r = await agir('films_demander', un ? { id: b.id, sha: a.dataset.sha } : { id: b.id });
        appliquer(r.boutique); toast('Les films partent chez fal', 'ok'); suivreFilms(); return;
      }
      if (act === 'film-garder' || act === 'film-ecarter') {
        if (act === 'film-ecarter' && !(await confirmer('Retirer ce film ?', 'La photo reste à sa place, le film quitte la boutique (republiée dans la minute). Son fichier est effacé.', 'Retirer'))) return;
        a.disabled = true;
        const r = await agir(act === 'film-garder' ? 'film_garder' : 'film_ecarter', { id: b.id, sha: a.dataset.sha });
        appliquer(r.boutique); toast(act === 'film-garder' ? 'Le film part sur la boutique' : 'Film retiré', 'ok'); return;
      }
      if (act === 'decor-lancer') {
        const s = b.studio_photo || {}, nom = ((s.decors || {}).noms || {})[a.dataset.saison] || a.dataset.saison;
        if (!(await confirmer('Faire le décor « ' + nom + ' » ?', 'Iris refait l\'ouverture, le bandeau, deux moments et le produit posé dans ce décor, Salomé contrôle chaque image contre les vraies photos. Environ ' + dollars(s.devis_saison) + ' au plus, sur ton budget IA du jour. Le décor sort sur la boutique pendant sa saison, puis les images de toujours reviennent.', 'Faire le décor'))) return;
        a.disabled = true;
        const r = await agir('decor_lancer', { id: b.id, saison: a.dataset.saison });
        appliquer(r.boutique); toast(r.note || 'Iris prépare le décor', 'ok'); if (!r.note) demarrerSuivi(); return;
      }
      if (act === 'concept-refaire') {
        if (!(await confirmer('Chercher le concept ?', 'Oscar imagine trois grandes idées pour la marque, un jury les note sur six critères et aiguise la meilleure. Environ ' + dollars(b.concept_devis || 0.3) + ' sur ta clé Claude. La boutique ne change pas : ses textes, photos et pubs s\'en serviront quand tu les referas.', 'Chercher'))) return;
        a.disabled = true;
        const r = await agir('concept_refaire', { id: b.id });
        appliquer(r.boutique); demarrerSuivi(); toast('Oscar cherche la grande idée', 'ok'); return;
      }
      if (act === 'modele3d-retoucher') {
        const px = (((b.modele3d || {}).prix_retouche) || 0.3) + 0.05;
        if (!(await confirmer('Repeindre le modèle 3D ?', 'Élise repeint le modèle d\'après la vraie photo : environ ' + dollars(px) + ' sur ton budget IA du jour, puis l\'usine refait les rendus (gratuit) et le contrôle recommence. Fidèle, ses vidéos vont sur la fiche ; sinon rien ne change sur la boutique.', 'Repeindre'))) return;
        a.disabled = true;
        const r = await agir('modele3d_retoucher', { id: b.id });
        S.mv3d = null; appliquer(r.boutique); toast('Élise repeint le modèle 3D', 'ok'); suivre3d(); return;
      }
      if (act === 'modele3d-refaire') {
        if (!(await confirmer('Refaire le modèle 3D ?', 'Une nouvelle reconstruction à partir des photos gardées : environ ' + dollars(((b.modele3d || {}).prix) || 1.2) + ' chez fal sur ton budget IA du jour, puis les rendus à l\'usine (gratuit). L\'ancien modèle et ses rendus sont effacés.', 'Refaire'))) return;
        a.disabled = true;
        const r = await agir('modele3d_refaire', { id: b.id });
        S.mv3d = null; appliquer(r.boutique); toast('Élise refait le modèle 3D', 'ok'); return;
      }
      if (act === 'videos-relancer' || act === 'videos-montage') { a.disabled = true; const r = await agir(act === 'videos-relancer' ? 'videos_relancer' : 'videos_montage', { id: b.id }); appliquer(r.boutique); return; }
      if (act === 'voir-page') { S.apercu.page = a.dataset.page; majApercu(); return; }
      if (act === 'choisir-logo') {
        const v2 = Number((b.identite || {}).version) === 2;
        if (v2 && !(await confirmer('Mettre la piste « ' + a.dataset.nom + ' » sur la boutique ?', 'Son logo, son icône, ses couleurs et ses polices remplacent ceux de la boutique' + (b.statut === 'en_ligne' ? ', en ligne dès la prochaine publication.' : '.'), 'Choisir cette piste'))) return;
        const r = await agir('logo_choisir', { id: b.id, index: Number(a.dataset.i) }); S.b = null; appliquer(r.boutique, true); toast((v2 ? 'Piste mise sur la boutique' : 'Logo mis sur la boutique') + (r.publication ? ' · ' + r.publication : ''), 'ok'); demarrerSuivi(); return;
      }
      if (act === 'refaire-marque') {
        if (!(await confirmer('Refaire la marque ?', 'Clémence compose trois nouvelles pistes, Salomé les juge sur planche. Environ ' + usd(Number(a.dataset.devis)) + ' sur ta clé Claude. La boutique ne change pas tant que tu ne choisis pas une piste.', 'Refaire la marque'))) return;
        const r = await agir('marque_refaire', { id: b.id }); S.b = null; appliquer(r.boutique, true); toast('Clémence s\'y met', 'ok'); demarrerSuivi(); return;
      }
      if (act === 'prendre-nom') {
        if (!(await confirmer('Prendre le nom « ' + a.dataset.nom + ' » ?', (a.dataset.conflit ? 'Attention : Arthur a trouvé une marque proche déjà utilisée. ' : '') + 'Le nom change partout dans la boutique. Le logo garde l\'ancien nom : refais la mission « Le logo » ensuite pour le redessiner.', 'Prendre ce nom', !!a.dataset.conflit))) return;
        await sauver({ marque: { nom: a.dataset.nom } }, 'Nom changé'); return;
      }
      if (act === 'relancer') { const r = await agir('relancer', { id: b.id }); S.b = null; appliquer(r.boutique, true); demarrerSuivi(); return; }
      if (act === 'reprendre') { const r = await agir('reprendre', { id: b.id }); S.b = null; appliquer(r.boutique, true); toast('L\'équipe reprend ces missions', 'ok'); demarrerSuivi(); return; }
      if (act === 'refaire') {
        const etape = a.dataset.etape, e2 = b.chaine.find((x) => x.id === etape), ag = S.d.equipe[e2.agent];
        if (!(await confirmer('Refaire « ' + e2.nom + ' » ?', ag.prenom + ' recommence, puis toutes les étapes suivantes.' + (b.publie_le ? ' La boutique reste en ligne telle quelle et se met à jour à la fin.' : '') + ' Tes retouches à la main sur ces étapes seront remplacées.', 'Refaire'))) return;
        const r = await agir('refaire', { id: b.id, etape }); S.b = null; appliquer(r.boutique, true); demarrerSuivi(); return;
      }
      if (act === 'maison-valider') {
        const pids = $$('[data-assort]').filter((x) => x.checked).map((x) => x.value);
        if (!pids.length) return toast('Coche au moins un produit.', 'ko');
        if (!(await confirmer('Valider ' + pids.length + ' produit' + (pids.length > 1 ? 's' : '') + ' ?', 'Chacun devient une page de la maison et part en fabrication : sa fiche, son fournisseur, son offre, ses textes (sur ta clé Claude, dans ton budget du jour). La maison fait en parallèle ses études, sa marque et son accueil. Rien n\'est acheté.', 'Valider'))) return;
        a.disabled = true;
        const r = await agir('maison_valider', { id: b.id, pids });
        await charger(); majCoquille(); S.b = null; appliquer(r.boutique, true); toast(r.boutiques.length + ' produit' + (r.boutiques.length > 1 ? 's partent' : ' part') + ' en fabrication', 'ok'); demarrerSuivi(); return;
      }
      if (act === 'domaine-proposer') {
        const champ = a.parentNode && a.parentNode.querySelector('[data-domaine-nom]');
        a.disabled = true; a.textContent = 'Le registre répond…';
        const r = await agir('domaine_proposer', { id: b.id, nom: champ ? champ.value.trim() : '' });
        S.b = null; appliquer(r.boutique, true); return;
      }
      if (act === 'domaine-brancher') {
        const champ = a.parentNode && a.parentNode.querySelector('[data-domaine-externe]'), d = champ ? champ.value.trim() : '';
        if (!d) { toast('Tape ton domaine, par exemple ' + exempleDomaine(b), 'erreur'); if (champ) champ.focus(); return; }
        if (!(await confirmer('Brancher ' + d + ' sur la maison ?', 'Rien n\'est acheté. La tour le pose sur le projet Vercel de la maison et te montre les réglages DNS à faire chez ton registrar ; dès qu\'ils répondent, la maison passe sur ce domaine et les anciennes adresses y renvoient.', 'Brancher'))) return;
        a.disabled = true;
        const r = await agir('domaine_brancher', { id: b.id, domaine: d });
        S.b = null; appliquer(r.boutique, true); toast(r.domaine + ' est posé : fais les réglages DNS affichés', 'ok'); demarrerSuivi(); return;
      }
      if (act === 'domaine-acheter') {
        const d = a.dataset.domaine, prix = Number(a.dataset.prix), renouv = Number(a.dataset.renouv) || 0;
        if (!(await confirmer('Acheter ' + d + ' pour ' + dollars(prix) + ' ?', 'Vercel prend ' + dollars(prix) + ' sur la carte de ton compte Vercel pour la première année' + (renouv ? ', puis ' + dollars(renouv) + ' par an (renouvellement automatique, que tu peux couper dans Vercel)' : '') + '. Le titulaire est ton identité de vendeur. Ensuite la tour branche le domaine et y met la maison : compte quelques heures avant qu\'il réponde partout.', 'Acheter ' + d))) return;
        a.disabled = true;
        const r = await agir('domaine_acheter', { id: b.id, domaine: d, prix_vu: prix });
        S.b = null; appliquer(r.boutique, true); toast(r.attente ? 'Achat envoyé : le registre n\'a pas encore répondu, la tour vérifie au prochain passage' : d + ' est commandé', 'ok'); demarrerSuivi(); return;
      }
      if (act === 'maison-photos') {
        if (!(await confirmer('Faire les photos des ' + a.dataset.n + ' produits ?', 'Iris met chaque produit en scène, un par un (le vrai produit, contrôlé contre ses photos) : environ ' + dollars(Number(a.dataset.devis)) + ' au plus en tout, chez fal et Claude, sur ton budget du jour. Les images ratées ne sont pas gardées.', 'Lancer'))) return;
        a.disabled = true;
        const r = await agir('maison_photos', { id: b.id });
        S.b = null; appliquer(r.boutique, true); toast('Iris s\'y met : ' + r.demandes + ' produit' + (r.demandes > 1 ? 's' : '') + (r.non.length ? ' (' + r.non.length + ' pas encore prêt' + (r.non.length > 1 ? 's' : '') + ')' : ''), 'ok'); return;
      }
      if (act === 'publier') { const r = await agir('publier', { id: b.id }); S.b = null; appliquer(r.boutique, true); toast(r.publication, 'ok'); demarrerSuivi(); return; }
      if (act === 'pause') { const r = await agir('pause', { id: b.id, pause: b.statut !== 'pause' }); S.b = null; appliquer(r.boutique, true); toast(r.publication, 'ok'); demarrerSuivi(); return; }
      if (act === 'archiver') {
        if (!(await confirmer('Archiver ' + (b.nom || 'cette boutique') + ' ?', b.statut === 'en_ligne' ? 'Elle disparaît d\'internet à la prochaine publication. Ses commandes restent dans le Comptoir.' : 'Elle sort de la liste. Ses commandes restent dans le Comptoir.', 'Archiver', true))) return;
        await agir('archiver', { id: b.id }); await charger(); majCoquille(); location.hash = '#/sites'; return;
      }
    } catch (x) { toast(x.message, 'ko'); }
  });
  // déposer des photos sur la zone (glisser-déposer)
  document.addEventListener('dragover', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) { e.preventDefault(); z.classList.add('survol'); } });
  document.addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) z.classList.remove('survol'); });
  document.addEventListener('drop', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) { e.preventDefault(); z.classList.remove('survol'); ajouterFichiers(e.dataTransfer.files); } });
  // (et des vidéos sur la leur)
  document.addEventListener('dragover', (e) => { const z = e.target.closest && e.target.closest('[data-depot-videos]'); if (z) { e.preventDefault(); z.classList.add('survol'); } });
  document.addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('[data-depot-videos]'); if (z) z.classList.remove('survol'); });
  document.addEventListener('drop', (e) => { const z = e.target.closest && e.target.closest('[data-depot-videos]'); if (z) { e.preventDefault(); z.classList.remove('survol'); deposerVideos(e.dataTransfer.files); } });
  document.addEventListener('keydown', (e) => {
    const z = e.target.closest && e.target.closest('[data-depot], [data-depot-videos]');
    if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('input', z).click(); }
    const tr = e.target.closest && e.target.closest('tr[data-commande]');
    if (tr && e.key === 'Enter') tr.click();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.b && aSuivre(S.b)) { rafraichir(); demarrerSuivi(); } });
  window.addEventListener('beforeunload', (e) => { if (S.sale || S.creation) { e.preventDefault(); e.returnValue = ''; } });

  /* ── le dossier de la marque : tout ce que l'équipe a produit ── */
  const PARTIES = [['fournisseurs', 'Fournisseurs', 'sami'], ['marche', 'Marché et niche', 'camille'], ['concurrents', 'Veille', 'victor'], ['analyse', 'Concurrence', 'victor'], ['voix_client', 'Voix du client', 'chloe'], ['concept', 'Le concept', 'oscar'], ['plateforme', 'Plateforme', 'lena'], ['naming', 'Nom et voix', 'arthur'], ['charte', 'Charte', 'salome'], ['mots_cles', 'SEO', 'sofia'], ['audit', 'Audit SEO', 'hugo'], ['pub_google', 'Google Ads', 'max'], ['pub_social', 'Meta et TikTok', 'zoe'], ['rapport', 'Rapport', 'margaux']];
  function panneauDossier(b) {
    const d = b.dossier || {}, e = (b.offre || {}).economie, r = d.rapport || {};
    const faites = PARTIES.filter(([k]) => d[k]);
    if (!faites.length && !e) return attenteEquipe('Le dossier se remplit à chaque mission : fournisseurs, marché, concurrence, clients, marque, SEO, publicité.');
    const k = (l, v, s) => '<div class="kpi-carte"><span>' + esc(l) + '</span><strong class="mono">' + v + '</strong>' + (s ? '<small>' + esc(s) + '</small>' : '') + '</div>';
    let h = '<div class="formulaire"><button type="button" class="btn noir grand" data-action="ouvrir-dossier">Ouvrir le dossier complet</button><p class="petit doux">Un document à lire, imprimer ou enregistrer en PDF : chaque mission, ses chiffres, ses sources.</p>';
    if (r.resume) h += '<div class="note-margaux"><strong>Margaux</strong><p>' + esc(r.resume) + '</p></div>';
    if (e) h += '<div class="kpis-grille">' + k('Marge avant pub', eur(e.unite.marge), String(e.unite.taux_marge).replace('.', ',') + ' % du prix') + k('Coût rendu', eur(e.unite.cout_rendu.total), 'produit, port, douane') + k('ROAS de rentabilité', e.unite.roas_seuil ? String(e.unite.roas_seuil).replace('.', ',') : 'perte', 'pub max. ' + eur(e.unite.cpa_max) + ' par vente') + k('Score SEO', d.audit ? d.audit.score + '/100' : '…') + '</div>';
    const m = d.marche;
    if (m) h += '<h3 class="titre-bloc">La niche</h3><p><strong>' + esc(m.niche_recommandee || '') + '</strong>. ' + esc(m.raison_niche || '') + '</p><p class="petit doux">Marché ' + esc(String((m.verdict || {}).note || '').replace('.', ',')) + '/10, demande ' + esc((m.demande || {}).niveau || '') + ', tendance ' + esc((m.demande || {}).tendance || '') + '.</p>';
    const a = d.analyse;
    if (a && a.angle_differenciant) h += '<h3 class="titre-bloc">La place à prendre</h3><p>' + esc(a.angle_differenciant) + '</p>';
    const fo = d.fournisseurs;
    if (fo && (fo.offres || []).length) h += '<h3 class="titre-bloc">Le fournisseur</h3><p>' + esc(fo.offres[0].fournisseur) + ' (' + esc(fo.offres[0].entrepot) + ') : <span class="mono">' + eur(fo.offres[0].cout_rendu.total) + '</span> rendu en France, ' + fo.offres.length + ' offres comparées' + (fo.cj && fo.cj.offres ? ', dont ' + fo.cj.offres + ' au prix CJ réel' : '') + '.</p>';
    // (une mission « faite » dont le livrable est vide n'est pas prête : elle attend sa reprise, bandeau en haut)
    const videDe = (cle) => (b.chaine || []).some((x) => x.id === cle && x.vide);
    h += '<h3 class="titre-bloc">Les livrables</h3><ul class="livrables">' + PARTIES.map(([cle, nom, ag]) => '<li class="' + (d[cle] && !videDe(cle) ? 'fait' : '') + '"><span class="avatar petit" style="--c:' + esc((S.d.equipe[ag] || {}).couleur || '#999') + '">' + esc(((S.d.equipe[ag] || {}).prenom || '?')[0]) + '</span><span>' + esc(nom) + '</span><span class="doux petit">' + (videDe(cle) ? '<span class="rouge-texte">vide, à refaire</span>' : d[cle] ? 'prêt' : 'à venir') + '</span></li>').join('') + '</ul></div>';
    return h;
  }
  async function ouvrirDossier(b) {
    fermerDossier();
    const v = document.createElement('div');
    v.className = 'dossier-voile';
    v.innerHTML = '<div class="dossier-boite" role="dialog" aria-modal="true" aria-label="Le dossier de la marque"><div class="dossier-barre"><strong>Dossier de ' + esc(b.nom || 'la marque') + '</strong><span class="doux petit">Tout le travail de l\'équipe</span><button type="button" class="btn" data-action="imprimer-dossier">Imprimer ou PDF</button><button type="button" class="btn fantome" data-action="fermer-dossier" aria-label="Fermer">Fermer</button></div><iframe title="Dossier de la marque" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals"></iframe></div>';
    document.body.appendChild(v);
    v.addEventListener('click', (e) => { if (e.target === v) fermerDossier(); });
    try { const r = await lire('dossier', { id: b.id }); const f = $('iframe', v); if (f) f.srcdoc = r.html; }
    catch (x) { toast(x.message, 'ko'); fermerDossier(); }
  }
  function fermerDossier() { const v = $('.dossier-voile'); if (v) v.remove(); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fermerDossier(); });

  /* ── le studio de marque : trois pistes complètes, chacune sur sa planche, jugées par Salomé ── */
  function pistesMarque(b) {
    const id = b.identite || {}, lg = id.logos || [], L = b.liens || {};
    const surBoutique = lg.findIndex((x, i) => i === Number(id.choisi) && x.valide === true);
    const FICHIERS = [['mot', 'Logo'], ['mot_inverse', 'Logo inversé'], ['mot_accent', 'Logo sur l\'accent'], ['monogramme', 'Icône'], ['sceau', 'Sceau'], ['sceau_inverse', 'Sceau inversé'], ['planche', 'Planche (SVG)'], ['planche_png', 'Planche (PNG)']];
    let h = '<h3 class="titre-bloc">La marque</h3>';
    if (id.avis) h += '<p class="avis-da"><strong>Salomé, directrice artistique :</strong> ' + esc(id.avis) + '</p>';
    h += '<div class="pistes-grille">' + lg.map((x, i) => {
      const f = x.fichiers || {}, png = L[f.planche_png], retenue = i === Number(id.retenue != null ? id.retenue : id.choisi) && x.note, enLigne = i === surBoutique;
      const avis = [x.force ? esc(x.force) : '', x.probleme && !/^aucun/i.test(x.probleme) ? 'À reprendre : ' + esc(x.probleme) : ''].filter(Boolean).join(' ');
      return '<article class="piste-carte' + (enLigne ? ' choisi' : '') + '">' +
        (png ? '<a class="piste-planche" href="' + esc(png) + '" target="_blank" rel="noopener" title="Ouvrir la planche en grand"><img src="' + esc(png) + '" alt="Planche de la piste ' + (i + 1) + ', ' + esc(x.nom) + '" loading="lazy"></a>' : '') +
        '<div class="piste-infos"><div class="piste-tete"><strong>' + esc(x.nom) + '</strong>' + (x.note ? '<span class="pill">' + x.note + '/10</span>' : '') + (retenue ? '<span class="pill">Retenue par Salomé</span>' : '') + (enLigne ? '<span class="pill vert">Sur la boutique</span>' : '') + '</div>' +
        '<p class="petit">' + esc(x.idee || '') + '</p>' + (avis ? '<p class="petit doux">' + avis + '</p>' : '') + (x.corrigee ? '<p class="petit doux">Retouchée par Salomé avant de t\'être montrée.</p>' : '') +
        '<div class="piste-actions">' + (enLigne ? '<span class="petit doux">Son logo, son icône, ses couleurs et ses polices sont sur la boutique.</span>' : '<button type="button" class="btn petit' + (retenue ? ' noir' : '') + '" data-action="choisir-logo" data-i="' + i + '" data-nom="' + esc(x.nom) + '">Choisir cette piste</button>') +
        '</div><details class="piste-fichiers"><summary>Les fichiers</summary><p class="logo-fichiers">' + FICHIERS.filter(([k]) => f[k] && L[f[k]]).map(([k, nom]) => '<a href="' + esc(L[f[k]]) + '" download="' + esc((b.slug || 'marque') + '-' + k.replace('_', '-') + (k === 'planche_png' ? '.png' : '.svg')) + '" target="_blank" rel="noopener">' + esc(nom) + '</a>').join(' · ') + '</p></details></div></article>';
    }).join('') + '</div>';
    if (surBoutique < 0) h += '<p class="petit">Aucune piste n\'est encore sur la boutique : elle affiche le nom de la marque dans sa police. Choisir une piste y met son logo, son icône, ses couleurs et ses polices, telles que la planche les montre.</p>';
    return h + refaireMarque(b);
  }
  // refaire la marque (le studio : trois pistes sur planche), au prix affiché ; ou, pendant qu'elle se refait, où on en est
  function refaireMarque(b) {
    const ch = (b.chaine || []).find((x) => x.id === 'logo') || {};
    if (ch.etat && ch.etat !== 'fait') return '<p class="petit piste-attente"><span class="pulse" aria-hidden="true"></span>Clémence compose trois nouvelles pistes ; Salomé les jugera sur planche avant qu\'elles arrivent ici.</p>';
    if (b.refaire_marque && b.refaire_marque.possible) return '<div class="piste-refaire"><button type="button" class="btn petit" data-action="refaire-marque" data-devis="' + esc(String(b.refaire_marque.devis)) + '">' + (Number((b.identite || {}).version) === 2 ? 'Refaire la marque' : 'Passer au studio de marque') + ' (environ ' + usd(b.refaire_marque.devis) + ')</button><span class="petit doux">Trois pistes complètes (logo, icône, sceau, couleurs, polices) sur leurs planches, jugées par Salomé. La boutique ne change pas tant que tu n\'en choisis pas une.</span></div>';
    return '';
  }

  /* ── le concept d'Oscar : la grande idée, ce qui la fait vivre, et le jugement du jury ── */
  const CRITERES_CONCEPT = { surprise: 'Surprise', verite: 'Vérité du client', difference: 'Différence', contenu: 'Contenu', credibilite: 'Crédibilité', simplicite: 'Simplicité' };
  function blocConcept(b) {
    const k = (b.dossier || {}).concept, m = (b.chaine || []).find((x) => x.id === 'concept') || {};
    const enCours = m.etat === 'en_cours' || (m.reprise && m.etat !== 'fait');
    if (!k || !k.concept) {
      if (enCours) return '<div class="concept concept-vide"><p class="surtitre">Le concept</p><p><span class="pulse" aria-hidden="true"></span> Oscar cherche la grande idée de la marque ; le jury la note ensuite.</p></div>';
      if (b.statut !== 'en_ligne') return '';
      return '<div class="concept concept-vide"><p class="surtitre">Le concept</p><p>Cette marque est née avant Oscar : elle n\'a pas encore sa grande idée. Il en imagine trois (la vérité du client, le rituel, le signe qui revient, la série de contenus, l\'offre qui porte un nom, le coup de lancement), le jury les note et aiguise la meilleure. Les textes, les photos, les pubs et les réseaux que tu referas s\'en serviront.</p>' +
        '<div class="video-actions"><button type="button" class="btn" data-action="concept-refaire">Trouver le concept (environ ' + dollars(b.concept_devis || 0.3) + ')</button></div></div>';
    }
    const c = k.concept, j = k.jury || {}, n = (j.notes || [])[j.choisi] || {};
    const ligne = (titre, txt) => (txt ? '<div><dt>' + titre + '</dt><dd>' + esc(txt) + '</dd></div>' : '');
    const se = c.serie || {};
    let h = '<div class="concept"><p class="surtitre">Le concept' + (n.score ? ' <span class="pill vert">' + n.score + '/100 au jury</span>' : '') + '</p><p class="grand-texte">' + esc(c.nom) + '</p><p class="concept-idee">' + esc(c.idee) + '</p>' +
      (c.manifeste ? '<blockquote class="concept-manifeste">' + esc(c.manifeste) + '</blockquote>' : '') +
      '<dl class="concept-grille">' + ligne('La vérité du client', c.insight) + ligne('Contre', c.tension) + ligne('Le rituel', c.rituel) + ligne('Le signe qui revient', c.totem) +
      (se.nom ? '<div><dt>La série</dt><dd><strong>' + esc(se.nom) + '</strong> : ' + esc(se.format || '') + ((se.episodes || []).length ? '<ul>' + se.episodes.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '</dd></div>' : '') +
      ligne('L\'offre qui porte un nom', c.offre_signature) + ligne('Le coup de lancement', c.coup) + ligne('La preuve', c.preuve) + ligne('Ce que personne d\'autre ne peut dire', c.difference) + ligne('Toute la collection', c.collection) + '</dl>' +
      ((c.mots || []).length ? '<p class="petit"><strong>Nos mots :</strong> ' + c.mots.map(esc).join(', ') + ((c.jamais || []).length ? ' · <strong>jamais :</strong> ' + c.jamais.map(esc).join(', ') : '') + '</p>' : '') +
      (j.avis ? '<div class="note-margaux"><strong>Le jury</strong><p>' + esc(j.avis) + '</p>' + ((j.faiblesses || []).length ? '<p class="petit doux">Aiguisé : ' + j.faiblesses.map(esc).join(' ; ') + '</p>' : '') + '</div>' : '');
    if ((k.territoires || []).length > 1) {
      h += '<details class="concept-autres"><summary class="petit">Les trois idées d\'Oscar et leurs notes</summary><ol>' + k.territoires.map((t, i) => {
        const nt = (j.notes || [])[i] || {};
        return '<li' + (i === j.choisi ? ' class="choisi"' : '') + '><strong>' + esc(t.nom) + '</strong>' + (nt.score ? ' <span class="mono">' + nt.score + '/100</span>' : '') + '<p>' + esc(t.idee) + '</p>' +
          '<p class="petit doux">' + Object.keys(CRITERES_CONCEPT).map((cr) => CRITERES_CONCEPT[cr] + ' ' + (nt[cr] || '?')).join(' · ') + (nt.remarque ? '. ' + esc(nt.remarque) : '') + '</p></li>';
      }).join('') + '</ol></details>';
    }
    if (!enCours && b.statut === 'en_ligne') h += '<div class="video-actions"><button type="button" class="btn fantome petit" data-action="concept-refaire">Chercher un autre concept (environ ' + dollars(b.concept_devis || 0.3) + ')</button></div>';
    return h + '</div>';
  }
  /* ── la marque : le logo choisi, le nom, la plateforme, la palette ── */
  function panneauMarque(b) {
    const d = b.dossier || {}, id = b.identite || {}, lg = id.logos || [], n = d.naming, p = d.plateforme, ch = d.charte, L = b.liens || {};
    if (!p && !n && !lg.length && !d.concept) return attenteEquipe('Oscar, Léna, Arthur, Salomé, Clémence et Élise construisent la marque après les études et l\'offre.');
    let h = '<div class="formulaire">' + blocConcept(b);
    if (p) h += '<div class="plateforme"><p class="surtitre">La niche</p><p class="grand-texte">' + esc((p.niche || {}).nom || '') + '</p><p>' + esc(p.promesse || '') + '</p><p class="petit doux">Contre : ' + esc((p.niche || {}).ennemi || '') + ' · Archétype : ' + esc(p.archetype || '') + ' · ' + esc((p.personnalite || []).join(', ')) + '</p></div>';
    if (lg.length && Number(id.version) === 2) h += pistesMarque(b);
    else if (lg.length) {
      const pal = (b.da || {}).palette || {};
      const VERSIONS = { horizontal: 'horizontal', vertical: 'vertical', mot: 'mot', symbole: 'symbole', monogramme: 'icône', horizontal_inverse: 'horizontal inversé', mot_inverse: 'mot inversé', symbole_inverse: 'symbole inversé' };
      h += '<h3 class="titre-bloc">Le logo</h3><div class="logos-grille">' + lg.map((x, i) => {
        const choisi = i === Number(id.choisi), f = x.fichiers || {}, inverse = f.horizontal_inverse || f.mot_inverse;
        // chaque piste telle qu'elle servira : sur le fond de la boutique, sur l'autre fond, et en icône jusqu'à 16 px
        return '<div class="logo-carte' + (choisi ? ' choisi' : '') + '"><div class="logo-planche" style="background:' + esc(pal.fond || '#fff') + '"><img src="' + esc(L[f.horizontal || f.mot] || '') + '" alt="Logo ' + esc(x.nom) + '"></div>' +
          (inverse && L[inverse] ? '<div class="logo-planche" style="background:' + esc(pal.encre || '#111') + '"><img src="' + esc(L[inverse]) + '" alt=""></div>' : '') +
          (f.monogramme && L[f.monogramme] ? '<div class="logo-icones">' + [48, 32, 16].map((c) => '<img src="' + esc(L[f.monogramme]) + '" width="' + c + '" height="' + c + '" alt="">').join('') + '<span class="petit doux">Icône du site et avatar des réseaux</span></div>' : '') +
          '<div class="logo-infos"><strong>' + esc(x.nom) + '</strong><span class="petit doux">' + esc(x.idee || '') + '</span><span class="logo-fichiers">' + Object.keys(VERSIONS).filter((v) => f[v]).concat(Object.keys(f).filter((v) => !VERSIONS[v])).map((v) => '<a href="' + esc(L[f[v]] || '#') + '" download="' + esc((b.slug || 'logo') + '-' + v + '.svg') + '" target="_blank" rel="noopener">' + esc(VERSIONS[v] || v) + '</a>').join(' · ') + '</span>' +
          (choisi && x.valide === true ? '<span class="pill vert">Sur la boutique</span>' : '<button type="button" class="btn petit" data-action="choisir-logo" data-i="' + i + '">Mettre ce logo sur la boutique</button>') + '</div></div>';
      }).join('') + '</div>' + (lg.some((x, i) => i === Number(id.choisi) && x.valide === true) ? '' : '<p class="petit">Aucun logo n\'est sur la boutique : elle affiche le nom de la marque, composé dans sa police. Un logo n\'y va que si tu le choisis toi-même.</p>') +
        '<p class="petit doux">Les fichiers sont en SVG (vectoriel) : ils s\'agrandissent sans flou, pour l\'impression comme pour les réseaux.</p>' + refaireMarque(b);
    }
    if (n) {
      h += '<h3 class="titre-bloc">Le nom</h3><p><strong>' + esc((b.marque || {}).nom || '') + '</strong>' + (n.slogan ? ' · « ' + esc(n.slogan) + ' »' : '') + '</p><div class="table-defile"><table class="table"><thead><tr><th>Nom</th><th>Domaines</th><th></th></tr></thead><tbody>' +
        (n.candidats || []).slice(0, 8).map((x) => '<tr><td><strong>' + esc(x.nom) + '</strong> <span class="doux petit">' + x.score + '/10</span>' + (x.conflit ? ' <span class="pill rouge">marque proche</span>' : '') + '<br><span class="petit doux">' + esc(x.raison || '') + '</span></td><td class="petit">' + ((x.domaines || []).map((dm) => '<span class="' + (dm.libre === true ? 'vert-texte' : dm.libre === false ? 'doux' : '') + '">' + esc(dm.domaine) + (dm.libre === true ? ' libre' : dm.libre === false ? ' pris' : '') + '</span>').join('<br>') || '<span class="doux">non vérifié</span>') + '</td><td>' + (x.nom === (b.marque || {}).nom ? '<span class="pill vert">Retenu</span>' : '<button type="button" class="mini" data-action="prendre-nom" data-nom="' + esc(x.nom) + '"' + (x.conflit ? ' data-conflit="1"' : '') + '>Prendre</button>') + '</td></tr>').join('') + '</tbody></table></div>' +
        '<p class="petit doux">Un domaine libre se réserve dans Vercel (prochaine mission : achat en un clic, avec ta confirmation). Vérification de marques indicative : un dépôt INPI se fait avant d\'investir en publicité.</p>';
      if ((n.ton || {}).on_dit) h += '<div class="grille-2"><div><p class="surtitre">On dit</p><ul class="petit">' + n.ton.on_dit.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div><div><p class="surtitre">On ne dit pas</p><ul class="petit">' + (n.ton.on_ne_dit_pas || []).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div></div>';
    }
    if (ch && (ch.palette || []).length) h += '<h3 class="titre-bloc">La palette</h3><div class="palette-mini">' + ch.palette.map((x) => '<span title="' + esc(x.usage || '') + '"><i style="background:' + esc(x.hex) + '"></i><b>' + esc(x.nom) + '</b><small class="mono">' + esc(x.hex) + '</small></span>').join('') + '</div>';
    return h + '</div>';
  }

  /* ── pub et SEO : l'audit, les guides, Google Ads, Meta et TikTok, l'audience ── */
  function panneauPub(b) {
    const d = b.dossier || {}, au = d.audit, mc = d.mots_cles, g = d.pub_google, so = d.pub_social;
    const maison = b.genre === 'maison';
    let h = '<div class="formulaire">';
    if (maison) {
      // (une maison : la stratégie de Sofia par collection, le journal de Jeanne)
      if (mc && mc.principal) h += '<h3 class="titre-bloc">Les mots-clés (Sofia)</h3><p class="petit">Accueil : <strong>' + esc(mc.principal.mot_cle) + '</strong></p>' + ((mc.collections || []).length ? '<ul class="liste-simple">' + mc.collections.map((x) => '<li><strong>' + esc(x.h1 || x.cle) + '</strong> : ' + esc(x.mot_cle) + '<br><span class="petit doux">' + esc(x.title) + '</span></li>').join('') + '</ul>' : '');
      else h += attenteEquipe('Sofia choisit les mots-clés de l\'accueil et de chaque collection après la marque ; Jeanne écrit ensuite le journal.');
    } else if (au) {
      const ko = au.checks.filter((x) => !x.ok);
      h += '<div class="score-seo"><strong class="mono">' + au.score + '</strong><span>/100</span><p>Score SEO de Hugo, sur les vraies pages' + (mc && mc.principal && mc.principal.mot_cle ? ' · mot-clé « ' + esc(mc.principal.mot_cle) + ' »' : mc ? ' · la stratégie de mots-clés est à refaire' : '') + '</p></div>' +
        (ko.length ? '<ul class="checks">' + ko.map((x) => '<li><strong>' + esc(x.texte) + '</strong><br><span class="petit doux">' + esc(x.conseil || '') + '</span></li>').join('') + '</ul>' : '<p class="petit vert-texte">Tout est en ordre.</p>');
    } else h += attenteEquipe('Sofia, Jeanne et Hugo s\'occupent du SEO après la marque.');
    if (maison && (b.guides || []).length) h += '<h3 class="titre-bloc">Le journal de Jeanne</h3><ul class="liste-simple">' + b.guides.map((x) => '<li><button type="button" class="lien" data-action="voir-page" data-page="journal/' + esc(x.slug) + '">' + esc(x.titre) + '</button> <span class="petit doux">' + esc(x.mots || 0) + ' mots</span></li>').join('') + '</ul>';
    else if ((b.guides || []).length) h += '<h3 class="titre-bloc">Les guides de Jeanne</h3><ul class="liste-simple">' + b.guides.map((x) => '<li><button type="button" class="lien" data-action="voir-page" data-page="guides/' + esc(x.slug) + '">' + esc(x.titre) + '</button> <span class="doux petit">' + x.mots + ' mots · « ' + esc(x.mot_cle || '') + ' »</span></li>').join('') + '</ul>';
    if (b.url) {
      const flux = b.url + 'flux/google.xml';
      h += '<h3 class="titre-bloc">Google Shopping</h3><p class="petit doux">Le flux produit se met à jour à chaque publication. Dans Google Merchant Center : Produits, Ajouter une source, Fichier à une URL, colle cette adresse.</p><div class="copie"><code>' + esc(flux) + '</code><button type="button" class="mini" data-action="copier" data-texte="' + esc(flux) + '">Copier</button></div>';
    }
    if (g) {
      h += '<h3 class="titre-bloc">Google Ads (Max)</h3><div class="kpis-grille">' + '<div class="kpi-carte"><span>Budget</span><strong class="mono">' + eur(g.budget_jour) + '</strong><small>par jour</small></div><div class="kpi-carte"><span>Coût par vente visé</span><strong class="mono">' + eur(g.cpa_cible) + '</strong></div><div class="kpi-carte"><span>Maximum</span><strong class="mono">' + eur(g.cpa_max) + '</strong></div></div>' +
        '<p class="petit">' + esc(g.strategie || '') + '</p>' + horsCampagne(g) + (!(g.groupes || []).length ? '<p class="petit rouge-texte">La campagne est vide (aucun groupe d\'annonces) : rien à télécharger. Elle se refait avec la stratégie de mots-clés (bandeau en haut).</p>' : '<p><a class="btn" href="' + esc(API + '?op=export_google&id=' + b.id) + '" download>Télécharger pour Google Ads Editor</a></p><p class="petit doux">' + g.groupes.length + ' groupes d\'annonces, ' + g.groupes.reduce((s, x) => s + x.mots_cles.length, 0) + ' mots-clés, ' + (g.negatifs || []).length + ' négatifs. La campagne arrive EN PAUSE : rien n\'est dépensé tant que tu ne l\'actives pas.</p>');
    } else if (b.statut === 'en_ligne') h += '<p class="petit doux">Max prépare Google Ads dès que la boutique est en ligne.</p>';
    if (so) {
      const rg = so.regles || {};
      h += '<h3 class="titre-bloc">Meta et TikTok (Zoé)</h3>' + horsCampagne(so) + '<div class="regles"><p><strong>Budget de test :</strong> ' + eur(rg.budget_test_jour) + ' par jour</p><p><strong>Couper :</strong> ' + esc(rg.couper || '') + '</p><p><strong>Monter :</strong> ' + esc(rg.monter || '') + '</p></div>' +
        '<ol class="angles">' + (so.angles || []).map((a) => '<li><strong>' + esc(a.nom) + '</strong> <span class="pill contour">' + esc(a.format) + '</span><br>« ' + esc(a.accroche) + ' »<details><summary class="petit">Le script</summary><ul class="petit">' + (a.script || []).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul><p class="petit"><strong>Texte :</strong> ' + esc(a.texte || '') + '</p></details></li>').join('') + '</ol>';
    }
    if (so && so.boost) h += '<h3 class="titre-bloc">Mettre en avant ce qui marche</h3><div class="regles"><p><strong>Instagram :</strong> ' + esc(so.boost.instagram) + '</p><p><strong>TikTok :</strong> ' + esc(so.boost.tiktok) + '</p><p><strong>Catalogue Meta :</strong> ' + esc(so.boost.meta_catalogue) + '</p></div>' +
      (b.url ? '<p class="petit doux">Le flux des pièces pour le catalogue Meta (Commerce Manager, Catalogue, Sources de données, Flux de données planifié) : <span class="mono">' + esc(b.url + 'flux/google.xml') + '</span></p>' : '') +
      '<p class="petit doux">Rien ne se lance seul : tu lances chaque pub dans Meta ou TikTok, avec le budget que tu choisis. Les règles disent quand couper, garder, monter.</p>';
    h += blocFormats(b);
    h += '<h3 class="titre-bloc">L\'audience (30 jours, sans cookie)</h3><div data-audience class="petit doux">' + (b.statut === 'en_ligne' ? 'Chargement…' : 'Elle se compte dès que la boutique est en ligne.') + '</div>';
    return h + '</div>';
  }
  // Le bureau des formats : le compte qui marche le plus dans le secteur, ses vidéos, et nos formats (jamais ses vidéos)
  function blocFormats(b) {
    const f = (b.dossier || {}).formats;
    let h = '<h3 class="titre-bloc">Les formats qui marchent (Kenza et Zoé)</h3><p class="petit doux">Le compte qui a le plus d\'abonnés et de vues dans ton secteur, et les liens de ses vidéos qui ont le plus marché. La tour lit ce que la plateforme montre de chacune (la légende, l\'image d\'ouverture), Kenza en tire les formats (l\'accroche, la structure, le rythme, le texte à l\'écran) et les refait avec tes pièces et ta marque. Elle ne reprend jamais ses vidéos, ses mots, ses produits ni sa musique.</p>';
    if (f && (f.formats || []).length) {
      h += '<p class="petit">' + esc(f.compte || '') + (f.lecture ? ' : ' + esc(f.lecture) : '') + '</p><ol class="angles">' + f.formats.map((x) => '<li><strong>' + esc(x.nom) + '</strong>' + (x.frequence ? ' <span class="pill contour">' + esc(x.frequence) + '</span>' : '') + '<br>« ' + esc(x.accroche) + ' »<details><summary class="petit">La structure et les plans</summary><ul class="liste-simple">' + (x.structure || []).map((y) => '<li>' + esc(y) + '</li>').join('') + '</ul><p class="petit doux">Plans : ' + esc((x.plans || []).join(', ')) + (x.texte_ecran ? '. Texte à l\'écran : ' + esc(x.texte_ecran) : '') + (x.son ? '. Son : ' + esc(x.son) : '') + '</p></details></li>').join('') + '</ol>' +
        ((f.jamais || []).length ? '<p class="petit doux">Jamais : ' + esc(f.jamais.join(' ; ')) + '</p>' : '');
    }
    return h + '<form data-form="formats" class="formulaire" novalidate><label class="champ"><span>Le compte de référence</span><input name="compte" type="text" maxlength="60" placeholder="@lecompte" value="' + esc((f && f.compte) || '') + '"></label>' +
      '<label class="champ"><span>Les liens de ses vidéos qui ont le plus marché <em>huit au plus, un par ligne</em></span><textarea name="liens" rows="4" placeholder="https://www.tiktok.com/@compte/video/…">' + esc(((f && f.liens) || []).map((x) => x.url).join('\n')) + '</textarea></label>' +
      '<label class="champ"><span>Ce qui t\'a frappé <em>facultatif</em></span><input name="notes" type="text" maxlength="600" placeholder="Ex. 2 M de vues, le canapé qu\'on déballe en accéléré"></label>' +
      '<div class="video-actions"><button type="submit" class="btn">' + (f ? 'Refaire l\'étude' : 'Étudier les formats') + '</button><span class="petit doux">Quelques centimes sur ta clé Claude.</span></div></form>';
  }
  async function etudierFormats(form) {
    const b = S.b; if (!b) return;
    const bt = $('button[type="submit"]', form); bt.disabled = true; bt.textContent = 'Kenza regarde les vidéos…';
    try {
      const r = await agir('formats_etudier', { id: b.id, compte: form.compte.value.trim(), liens: form.liens.value.split(/\s+/).filter(Boolean), notes: form.notes.value.trim() });
      S.b = null; appliquer(r.boutique, true); toast('Les formats sont prêts (' + usd(r.cout) + ')', 'ok');
    } catch (e) { toast(e.message, 'ko'); bt.disabled = false; bt.textContent = 'Étudier les formats'; }
  }
  async function chargerAudience(b) {
    if (b.statut !== 'en_ligne') return;
    try {
      const r = await lire('stats', { id: b.id });
      const z = $('[data-audience]');
      if (!z || !S.b || S.b.id !== b.id) return;
      const tot = {};
      r.jours.forEach((j) => Object.entries(j.compteurs || {}).forEach(([k, v]) => { tot[k] = (tot[k] || 0) + Number(v || 0); }));
      if (!tot.vues) { z.textContent = 'Pas encore de visite.'; return; }
      const src = Object.keys(tot).filter((k) => /^src:/.test(k)).sort((x, y) => tot[y] - tot[x]).slice(0, 6);
      const max = Math.max.apply(null, r.jours.map((j) => (j.compteurs || {}).vues || 0).concat([1]));
      z.className = '';
      z.innerHTML = '<div class="kpis-grille"><div class="kpi-carte"><span>Visites</span><strong class="mono">' + tot.vues + '</strong></div><div class="kpi-carte"><span>Paniers</span><strong class="mono">' + (tot.paniers || 0) + '</strong><small>' + Math.round((tot.paniers || 0) / tot.vues * 1000) / 10 + ' %</small></div><div class="kpi-carte"><span>Paiements commencés</span><strong class="mono">' + (tot.paiements || 0) + '</strong></div></div>' +
        '<div class="histo">' + r.jours.map((j) => '<i style="height:' + Math.round(((j.compteurs || {}).vues || 0) / max * 100) + '%" title="' + esc(j.jour) + ' : ' + ((j.compteurs || {}).vues || 0) + '"></i>').join('') + '</div>' +
        '<p class="petit doux">D\'où ils viennent : ' + src.map((k) => esc(k.slice(4)) + ' ' + tot[k]).join(', ') + '.</p>';
    } catch (x) { /* plus tard */ }
  }

  /* ── les pubs vidéo de Kenza : le plan, le devis, la préparation, les vidéos ── */
  const PLAN3D = { tour: 'le produit en 3D tourne sur lui-même', approche: 'gros plan 3D, la caméra s\'approche', revele: 'le produit 3D sort du noir' };
  const ZOOM = { zoom_avant: 'vraie photo, zoom avant lent', zoom_arriere: 'vraie photo, zoom arrière lent' };
  const dollars = (x) => (Math.round(Number(x || 0) * 100) / 100).toFixed(2).replace('.', ',') + ' $';
  function carteVideo(b, p, pub, ancienne) {
    const L = b.liens || {};
    const src = L[p.video], img = L[p.vignette];
    const texte = pub ? [pub.legende, (pub.hashtags || []).join(' ')].filter(Boolean).join('\n\n') : '';
    return '<figure class="video-carte' + (ancienne ? ' ancienne' : '') + '"><div class="video-cadre">' + (src ? '<video src="' + esc(src) + '"' + (img ? ' poster="' + esc(img) + '"' : '') + ' controls playsinline preload="none"></video>' : '<span class="doux petit">Lien expiré, recharge la page</span>') + '</div>' +
      '<figcaption><strong>' + esc((pub && pub.nom) || 'Pub ' + p.n) + '</strong><span class="doux petit">' + (p.duree ? String(p.duree).replace('.', ',') + ' s' : '') + (ancienne ? ' · version précédente' : '') + '</span>' +
      '<span class="video-actions">' + (src ? '<a class="mini" href="' + esc(src) + '" download="' + esc((b.slug || 'pub') + '-' + p.n + '.mp4') + '" target="_blank" rel="noopener">MP4</a>' : '') + (L[p.srt] ? '<a class="mini" href="' + esc(L[p.srt]) + '" download="' + esc((b.slug || 'pub') + '-' + p.n + '.srt') + '" target="_blank" rel="noopener">Sous-titres</a>' : '') + (texte ? '<button type="button" class="mini" data-action="copier" data-texte="' + esc(texte) + '">Copier la légende</button>' : '') + '</span></figcaption></figure>';
  }
  function panneauVideos(b) {
    const v = b.videos || {}, pl = v.plan, t = v.tournage, m = S.d.moi;
    const avecN = (o) => Object.entries(o || {}).map(([n, p]) => Object.assign({ n: Number(n) }, p)).filter((p) => p.ok && p.video);
    const anciennes = avecN(v.anciennes);
    // (la maison : ses vidéos montrent plusieurs pièces ; les vraies vidéos se déposent sur chaque pièce)
    const enMaison = b.genre === 'maison';
    if (!pl && enMaison) return attenteEquipe('Kenza écrit trois vidéos de la maison (une composition entière, une collection, la maison en quelques pièces) dès que ses pièces ont leurs photos et leur 3D : les angles de Zoé, aux formats étudiés dans Pub et SEO, avec les vraies pièces seulement.') +
      (anciennes.length ? '<div class="formulaire"><h3 class="titre-bloc">Les vidéos précédentes</h3><div class="videos-grille">' + anciennes.map((p) => carteVideo(b, p, null, true)).join('') + '</div></div>' : '');
    if (!pl) return blocRushes(b) + attenteEquipe('Kenza écrit trois pubs vidéo verticales (TikTok, Reels, Shorts) une fois la boutique en ligne : les angles de Zoé, montés sur tes vraies vidéos du produit, ses plans 3D et ses vraies photos.') +
      (anciennes.length ? '<div class="formulaire"><h3 class="titre-bloc">Les vidéos précédentes</h3><div class="videos-grille">' + anciennes.map((p) => carteVideo(b, p, null, true)).join('') + '</div></div>' : '');
    let h = (enMaison ? '' : blocRushes(b)) + '<div class="formulaire">';
    // les vidéos montées
    const pretes = t && t.etat === 'pret' ? avecN(t.pubs) : [];
    const mot = enMaison ? 'vidéos' : 'pubs';
    if (pretes.length) h += '<h3 class="titre-bloc">Les ' + mot + ' prêtes</h3><div class="videos-grille">' + pretes.map((p) => carteVideo(b, p, pl.pubs.find((x) => x.n === p.n))).join('') + '</div>' +
      '<p class="petit doux">Verticales 1080 x 1920, son à -14 LUFS, sous-titres incrustés. ' + (enMaison ? 'Les images sont les vraies pièces de la maison : leurs plans 3D (reconstruits depuis leurs photos et validés) et leurs vraies photos.' : 'Les images sont le vrai produit : ses plans 3D (reconstruits depuis ses photos et validés) et ses vraies photos.') + ' La voix est une voix de synthèse.</p>';
    // la préparation en cours, ou arrêtée
    if (t && (t.etat === 'tournage' || t.etat === 'montage')) {
      const pr = t.progres || {}, f = (x) => (x ? x[0] + '/' + x[1] : '');
      h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Kenza</strong> ' + (t.etat === 'montage' ? 'monte les pubs à l\'usine (quelques minutes).' : 'enregistre les voix ' + f(pr.voix) + ' · musique ' + (pr.musique ? 'prête' : 'en cours') + '.') + ' <span class="doux">Dépensé : ' + dollars(t.depense) + ' sur ' + dollars(t.reserve) + ' réservés.</span></p></div>';
    } else if (t && t.etat === 'erreur') {
      h += '<div class="bandeau rouge"><p>' + esc(t.erreur || 'La préparation s\'est arrêtée.') + '</p><span class="video-actions"><button type="button" class="btn" data-action="videos-relancer">Relancer</button>' + (t.montage ? '<button type="button" class="btn fantome" data-action="videos-montage">Relancer seulement le montage</button>' : '') + '</span></div>';
    }
    if (t && (t.avertissements || []).length) h += '<p class="petit doux">' + t.avertissements.map(esc).join(' · ') + '</p>';
    // le devis et le feu vert
    const prets = v.plans3d || [], manque3d = pl.banque.some((p) => p.source === 'plan3d' && prets.indexOf(p.plan3d) < 0);
    const manqueFilm = pl.banque.some((p) => p.source === 'video' && (v.manque || []).indexOf(p.id) >= 0);
    if (!t || t.etat === 'pret') {
      const dv = v.devis || {}, d = dv.detail || {};
      const manque = !m.fal ? 'Il faut la clé fal (studio, Réglages, Connexions).' : !m.usine ? 'L\'usine de montage n\'est pas branchée (jeton GitHub de la tour).' : manque3d ? 'Ces pubs utilisent les plans 3D du produit : le studio 3D ne les a pas encore (onglet Studio 3D).' : manqueFilm ? 'Ces pubs utilisent une vidéo que tu as supprimée : demande à Kenza de réécrire les pubs (bouton plus haut).' : '';
      h += '<div class="devis-videos"><div><p class="surtitre">' + (t ? 'Refaire les ' : 'Préparer les ') + mot + '</p><p><strong class="mono">' + dollars(dv.total) + '</strong> pour les ' + pl.pubs.length + ' ' + mot + '</p>' +
        '<p class="petit doux">Les voix (' + (dv.caracteres || 0) + ' caractères, ' + dollars(d.voix) + ') et une musique (' + dollars(d.musique) + '), chez fal. Les images ne coûtent rien de plus : ce sont les plans 3D déjà rendus et les vraies photos. Pris sur ton budget IA du jour ; ce qui ne sert pas est rendu.</p></div>' +
        (manque ? '<p class="petit rouge-texte">' + esc(manque) + '</p>' : '<div class="video-actions"><button type="button" class="btn noir" data-action="videos-tourner">' + (t ? 'Refaire' : 'Préparer') + ' les ' + pl.pubs.length + ' ' + mot + '</button></div>') + '</div>';
    }
    if (anciennes.length && !pretes.length) h += '<h3 class="titre-bloc">Les vidéos précédentes</h3><div class="videos-grille">' + anciennes.map((p) => carteVideo(b, p, null, true)).join('') + '</div>';
    // le plan de Kenza : chaque plan est le vrai produit (un plan 3D ou une vraie photo)
    const L = b.liens || {}, f3 = ((b.modele3d || {}).fichiers || {}).plans || {};
    const filmee = (p) => { const c = ((b.rushes || {}).clips || []).find((x) => x.id === p.clip); return c ? (c.scenes || []).find((x) => x.n === p.scene) : null; };
    const imageDe = (p) => { if (!p) return null; if (p.vignette && L[p.vignette]) return L[p.vignette]; if (p.source === 'video') { const x = filmee(p); return x && x.vignette ? L[x.vignette] : null; } if (p.source === 'plan3d') { const x = f3[p.plan3d]; return x && x.vignette ? L[x.vignette] : null; } const s = (pl.sources || [])[p.image]; return s ? L[s.chemin] : null; };
    const srcDe = (id) => imageDe(pl.banque.find((x) => x.id === id));
    const nomPiece = (id) => ((pl.pieces || []).find((x) => x.id === id) || {}).nom || '';
    h += '<h3 class="titre-bloc">' + (enMaison ? 'Les plans des vraies pièces (réutilisés dans chaque vidéo)' : 'Les plans du vrai produit (réutilisés dans chaque pub)') + '</h3><div class="banque">' + pl.banque.map((p) => '<figure><span class="banque-img">' + (imageDe(p) ? '<img src="' + esc(imageDe(p)) + '" alt="" loading="lazy">' : '') + '<b>' + esc(p.id) + '</b>' + (p.source === 'plan3d' ? '<i class="pill bleu">3D</i>' : p.source === 'video' ? '<i class="pill vert">Filmé</i>' : '') + '</span><figcaption class="petit"><strong>' + esc(p.idee || '') + '</strong><br>' + (enMaison && nomPiece(p.piece) ? '<span>' + esc(nomPiece(p.piece)) + '</span><br>' : '') + '<span class="doux">' + esc(p.source === 'video' ? 'ta vidéo, ' + String(p.duree || '').replace('.', ',') + ' s' : p.source === 'plan3d' ? PLAN3D[String(p.plan3d || '').split(':').pop()] || 'plan 3D' : ZOOM[p.mouvement] || 'vraie photo') + (p.source === 'plan3d' && prets.indexOf(p.plan3d) < 0 ? ' · pas encore rendu' : '') + (p.source === 'video' && (v.manque || []).indexOf(p.id) >= 0 ? ' · vidéo supprimée' : '') + '</span></figcaption></figure>').join('') + '</div>';
    const SUJET = { composition: 'Composition', collection: 'Collection', maison: 'La maison' };
    h += pl.pubs.map((p) => '<article class="script"><div class="script-tete"><strong>' + esc(p.nom) + '</strong><span class="doux petit">' + [p.sujet ? esc(SUJET[p.sujet] || p.sujet) + (p.sujet_nom ? ' : ' + esc(p.sujet_nom) : '') + (p.prix_carte ? ', ' + esc(p.prix_carte) : '') + (p.format ? ', format « ' + esc(p.format) + ' »' : '') : '', esc(p.angle || ''), 'environ ' + String(p.duree).replace('.', ',') + ' s', 'voix ' + esc(p.voix)].filter(Boolean).join(' · ') + '</span></div>' +
      '<p class="accroche-ecran">' + esc(p.accroche || '') + '</p><ol class="repliques">' + p.repliques.map((r) => '<li><span class="banque-mini">' + (srcDe(r.plan) ? '<img src="' + esc(srcDe(r.plan)) + '" alt="" loading="lazy">' : '') + '</span><span>' + esc(r.texte) + (r.ecran ? ' <span class="pill contour">' + esc(r.ecran) + '</span>' : '') + '</span></li>').join('') + '</ol>' +
      '<p class="petit"><strong>Fin :</strong> ' + esc(p.cta) + (p.mention ? '<br><span class="doux">Mention sur la carte de fin : « ' + esc(p.mention) + ' »</span>' : '') + '</p>' + (p.legende ? '<p class="petit doux">' + esc(p.legende) + ' ' + esc((p.hashtags || []).join(' ')) + '</p>' : '') + '</article>').join('') +
      ((pl.ecartees || []).length ? '<p class="petit doux">' + pl.ecartees.length + ' pub' + (pl.ecartees.length > 1 ? 's' : '') + ' de Kenza écartée' + (pl.ecartees.length > 1 ? 's' : '') + ' par le code : ' + esc(pl.ecartees.map((x) => x.nom + ' (' + x.raisons.join(', ') + ')').join(' ; ')) + '.</p>' : '');
    return h + '</div>';
  }


  /* ── Yann, les réseaux : où publier, les textes de chaque réseau, le calendrier, les publications et leurs chiffres ── */
  const RX_ETAT = { programmee: 'Programmée', envoi: 'En route', publiee: 'Publiée', partielle: 'Publiée en partie', erreur: 'Arrêtée', annulee: 'Annulée' };
  const RX_COULEUR = { programmee: 'bleu', envoi: 'bleu', publiee: 'vert', partielle: 'jaune', erreur: 'rouge', annulee: 'contour' };
  const RX_COURT = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube', facebook: 'Facebook' };
  const milliers = (n) => (n == null ? '' : String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' '));
  function quandFuseau(d, tz) {
    try { return new Date(d).toLocaleString('fr-FR', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).replace(':', ' h '); }
    catch (x) { return quand(d); }
  }
  const villeFuseau = (tz) => String(tz || '').split('/').pop().replace(/_/g, ' ');
  // les comptes par upload-post : un profil, les comptes qu'il relie, la Page Facebook
  function rxComptesUp(b) {
    const rx = b.reseaux, r = rx.reglage;
    const profil = rx.profils.find((p) => p.username === r.profil) || null;
    const optionsProfil = '<option value="">Choisir…</option>' + rx.profils.map((p) => '<option value="' + esc(p.username) + '"' + (p.username === r.profil ? ' selected' : '') + '>' + esc(p.nom || p.username) + ' (' + Object.values(p.comptes).filter(Boolean).length + ' compte(s) relié(s))</option>').join('');
    let h = '<div class="rx-ligne"><label class="champ"><span>Profil upload-post de cette boutique</span><select data-rx-profil data-sans-sale>' + optionsProfil + '</select></label>' +
      '<span class="video-actions"><button type="button" class="btn petit" data-action="rx-profils">Actualiser</button>' + (r.profil ? '<button type="button" class="btn petit" data-action="rx-connecter">Relier mes comptes</button>' : '') + '</span></div>' +
      '<form data-form="rx-profil" data-sans-sale class="rx-ligne petit"><label class="champ"><span>Ou un nouveau profil (un par boutique, c\'est plus propre)</span><input name="nom" placeholder="' + esc(b.slug || 'ma-boutique') + '" pattern="[A-Za-z0-9_.\\-]{3,40}" maxlength="40"></label><button type="submit" class="btn petit">Créer le profil</button></form>';
    if (profil) {
      h += '<div class="rx-reseaux">' + Object.keys(rx.noms).map((k) => {
        const cpt = profil.comptes[k], coche = r.plateformes.indexOf(k) >= 0;
        return '<label class="rx-reseau' + (cpt ? '' : ' absent') + '"><input type="checkbox" data-sans-sale data-rx-reseau="' + k + '"' + (coche ? ' checked' : '') + (cpt ? '' : ' disabled') + '><span><strong>' + esc(rx.noms[k]) + '</strong><br><span class="doux petit">' + (cpt ? esc(cpt.pseudo || cpt.nom) + (cpt.reconnecter ? ' · <span class="rouge-texte">à reconnecter</span>' : '') : 'pas relié') + '</span></span></label>';
      }).join('') + '</div>';
      if (r.plateformes.indexOf('facebook') >= 0) h += '<label class="champ"><span>Page Facebook</span><select data-rx-page data-sans-sale><option value="">Choisir la Page…</option>' + rx.pages.map((p) => '<option value="' + esc(p.id) + '" data-nom="' + esc(p.nom) + '"' + (r.page_facebook && r.page_facebook.id === p.id ? ' selected' : '') + '>' + esc(p.nom) + (p.abonnes != null ? ' (' + milliers(p.abonnes) + ' abonnés)' : '') + '</option>').join('') + '</select><small>Meta ne publie que sur une Page, jamais sur un profil personnel.' + (rx.pages.length ? '' : ' Aucune Page trouvée : relie le compte Facebook qui gère la Page, puis « Actualiser ».') + '</small></label>';
    } else if (rx.profils.length === 0) h += '<p class="petit doux">Aucun profil pour l\'instant : crée-en un, puis « Relier mes comptes ».</p>';
    return h;
  }
  // les comptes par WoopSocial : un profil (un « projet » chez eux), puis chaque réseau se relie d'un clic
  function rxComptesWoop(b) {
    const rx = b.reseaux, r = rx.reglage, w = rx.woop || { projets: [], comptes: {} };
    const projet = w.projets.find((p) => p.id === r.projet) || null;
    const relies = (p, k) => (p.comptes[k] || []).filter((a) => a.relie);
    const combien = (p) => { const n = Object.keys(rx.noms).reduce((t, k) => t + relies(p, k).length, 0); return n + (n > 1 ? ' comptes reliés' : ' compte relié'); };
    let h = '<div class="rx-ligne"><label class="champ"><span>Profil WoopSocial de cette boutique</span><select data-rx-projet data-sans-sale><option value="">Choisir…</option>' + w.projets.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === r.projet ? ' selected' : '') + '>' + esc(p.nom) + ' (' + combien(p) + ')</option>').join('') + '</select></label>' +
      '<span class="video-actions"><button type="button" class="btn petit" data-action="rx-profils">Actualiser</button></span></div>';
    // (créer un profil ne se propose que tant que la boutique n'a pas le sien : un profil par marque)
    if (!projet) return h + '<form data-form="rx-projet" data-sans-sale class="rx-ligne petit"><label class="champ"><span>' + (w.projets.length ? 'Ou un nouveau profil, rien que pour cette marque' : 'Aucun profil chez WoopSocial pour l\'instant : crée celui de cette boutique') + '</span><input name="nom" placeholder="' + esc(b.nom || 'Ma boutique') + '" maxlength="60"></label><button type="submit" class="btn petit">Créer le profil</button></form>';
    h += '<div class="rx-reseaux">' + Object.keys(rx.noms).map((k) => {
      const tous = projet.comptes[k] || [], la = relies(projet, k), cpt = tous.find((a) => a.id === w.comptes[k]) || null, coche = r.plateformes.indexOf(k) >= 0;
      if (!la.length) return '<div class="rx-reseau sans"><span><strong>' + esc(rx.noms[k]) + '</strong><br><span class="petit ' + (tous.length ? 'rouge-texte' : 'doux') + '">' + (tous.length ? 'à reconnecter' : 'pas relié') + '</span></span><span class="video-actions">' + (coche ? '<button type="button" class="mini" data-action="rx-decocher" data-reseau="' + k + '">Décocher</button>' : '') + '<button type="button" class="mini fort" data-action="rx-relier" data-reseau="' + k + '">Relier</button></span></div>';
      return '<label class="rx-reseau"><input type="checkbox" data-sans-sale data-rx-reseau="' + k + '"' + (coche ? ' checked' : '') + '><span><strong>' + esc(rx.noms[k]) + '</strong><br><span class="doux petit">' + (cpt ? esc(cpt.pseudo || 'compte relié') : 'choisis le compte ci-dessous') + '</span></span></label>';
    }).join('') + '</div>';
    // plusieurs comptes d'un même réseau dans ce profil : lequel publie pour cette boutique
    Object.keys(rx.noms).forEach((k) => {
      const la = relies(projet, k);
      if (la.length > 1) h += '<label class="champ"><span>Compte ' + esc(RX_COURT[k]) + ' de cette boutique</span><select data-rx-compte="' + k + '" data-sans-sale><option value="">Choisir…</option>' + la.map((a) => '<option value="' + esc(a.id) + '"' + (a.id === w.comptes[k] ? ' selected' : '') + '>' + esc(a.pseudo || a.id) + '</option>').join('') + '</select></label>';
    });
    return h + '<p class="petit doux">Chaque compte se relie sur la page du réseau lui-même : la tour ne voit aucun mot de passe. Instagram demande un compte professionnel ou créateur ; Facebook publie sur une Page. L\'offre gratuite de WoopSocial relie 2 comptes en tout.</p>';
  }
  function rxReglage(b) {
    const rx = b.reseaux, r = rx.reglage, sv = rx.service, nomSv = rx.noms_services[sv];
    // aucun service branché : l'invitation
    if (!rx.services.woopsocial && !rx.services.uploadpost) return '<div class="rx-bloc"><h3 class="titre-bloc">Où publier</h3><p class="petit">Yann publie par un service qui relie tes comptes TikTok, Instagram, YouTube et Facebook : <strong>WoopSocial</strong> (gratuit pour 2 comptes) ou upload-post. Tu le branches une fois, dans les Réglages du Comptoir : la tour ne voit jamais les mots de passe de tes comptes.</p>' +
      '<div class="video-actions"><button type="button" class="btn noir" data-action="rx-brancher">Brancher WoopSocial</button></div><p class="petit doux">Sans lui, tout reste utilisable à la main : les textes de chaque réseau ci-dessous, et les MP4 de l\'onglet Vidéos.</p></div>';
    // le choix du service, quand les deux sont branchés (ou quand celui de cette boutique ne l'est plus)
    const choix = (rx.services.woopsocial && rx.services.uploadpost) || !rx.connecte
      ? '<div class="rx-service"><span class="petit doux">Cette boutique publie par</span><span class="segments" role="group" aria-label="Service de publication">' + ['woopsocial', 'uploadpost'].filter((k) => rx.services[k] || k === sv).map((k) => '<button type="button" class="seg' + (k === sv ? ' actif' : '') + '" data-action="rx-service" data-service="' + k + '" aria-pressed="' + (k === sv) + '">' + esc(rx.noms_services[k]) + '</button>').join('') + '</span></div>' : '';
    if (!rx.connecte) return '<div class="rx-bloc"><h3 class="titre-bloc">Où publier</h3>' + choix + '<p class="petit rouge-texte">' + esc(nomSv) + ' n\'est plus branché : rebranche-le dans les <a href="#/reglages">Réglages</a>, ou fais publier cette boutique par l\'autre service.</p></div>';
    return '<div class="rx-bloc"><h3 class="titre-bloc">Où publier</h3>' + choix + (sv === 'woopsocial' ? rxComptesWoop(b) : rxComptesUp(b)) +
      '<div class="rx-ligne"><label class="champ"><span>Heure de publication</span><select data-rx-heure data-sans-sale>' + Array.from({ length: 18 }, (_, k) => k + 6).map((x) => '<option value="' + x + '"' + (x === r.heure ? ' selected' : '') + '>' + x + ' h</option>').join('') + '</select><small>Heure de ' + esc(villeFuseau(r.fuseau)) + ', le pays de tes clients. Une pub par jour.</small></label></div>' +
      (rx.meilleure_heure ? '<p class="petit">Chez toi, les publications de <strong>' + rx.meilleure_heure.heure + ' h</strong> font mieux (' + milliers(rx.meilleure_heure.vues) + ' vues en moyenne sur ' + rx.meilleure_heure.sorties + ' sorties). <button type="button" class="mini" data-action="rx-heure" data-heure="' + rx.meilleure_heure.heure + '">Passer à ' + rx.meilleure_heure.heure + ' h</button></p>' : '') +
      '<label class="interrupteur"><input type="checkbox" data-sans-sale data-rx-ia' + (r.etiquette_ia ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>' + (sv === 'woopsocial' ? 'Poser l\'étiquette « fait avec l\'IA » sur TikTok et Instagram (la voix est une voix de synthèse ; WoopSocial ne la transmet pas à YouTube ni à Facebook)' : 'Poser l\'étiquette « fait avec l\'IA » (la voix est une voix de synthèse : les réseaux le demandent)') + '</span></label>' +
      '<label class="interrupteur"><input type="checkbox" data-sans-sale data-rx-auto' + (r.auto ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>Programmer chaque nouvelle série sans attendre mon clic</span></label>' +
      (sv === 'uploadpost' && rx.forfait ? '<p class="petit doux">upload-post : forfait ' + esc(rx.forfait.plan || '?') + (rx.forfait.limite != null ? ', limite ' + esc(rx.forfait.limite) : '') + '. Un envoi par pub, tous réseaux ensemble.</p>' : '') + '</div>';
  }
  function rxTexte(b, p, k) {
    const rx = b.reseaux, t = p.textes[k], pret = p.pret[k], lim = rx.limites[k], cle = p.cle + ':' + k;
    const entier = k === 'youtube' ? pret.titre + '\n\n' + pret.description : pret.texte;
    if (S.rxEdition === cle) {
      const champs = k === 'youtube'
        ? '<label class="champ"><span>Titre</span><input name="titre" maxlength="' + lim.titre + '" value="' + esc(t.titre) + '"></label><label class="champ"><span>Description</span><textarea name="description" rows="3" maxlength="' + lim.description + '">' + esc(t.description) + '</textarea></label><label class="champ"><span>Mots-clés (séparés par des virgules)</span><input name="tags" value="' + esc((t.tags || []).join(', ')) + '"></label>'
        : '<label class="champ"><span>Texte</span><textarea name="texte" rows="' + (k === 'instagram' ? 5 : 3) + '" maxlength="' + lim.texte + '">' + esc(t.texte) + '</textarea></label><label class="champ"><span>Mots-dièse (séparés par des virgules, ' + lim.tags[1] + ' au plus)</span><input name="hashtags" value="' + esc((t.hashtags || []).join(', ')) + '"></label>';
      return '<form class="rx-texte edition" data-form="rx-texte" data-cle="' + esc(p.cle) + '" data-reseau="' + k + '"><strong>' + esc(RX_COURT[k]) + '</strong>' + champs + '<span class="video-actions"><button type="submit" class="btn noir petit">Enregistrer</button><button type="button" class="btn petit" data-action="rx-fermer">Annuler</button></span></form>';
    }
    return '<div class="rx-texte"><div class="rx-texte-tete"><strong>' + esc(RX_COURT[k]) + '</strong>' + (p.libres.indexOf(k) < 0 && rx.reglage.plateformes.indexOf(k) >= 0 ? '<span class="pill vert">sortie ou programmée</span>' : '') +
      '<span class="video-actions"><button type="button" class="mini" data-action="copier" data-texte="' + esc(entier) + '">Copier</button><button type="button" class="mini" data-action="rx-editer" data-cle="' + esc(cle) + '">Modifier</button></span></div>' +
      (k === 'youtube' ? '<p class="rx-titre">' + esc(pret.titre) + '</p><p class="rx-corps">' + esc(pret.description) + '</p>' : '<p class="rx-corps">' + esc(pret.texte) + '</p>') + '</div>';
  }
  function rxPub(b, p) {
    const rx = b.reseaux, L = b.liens || {}, img = L[p.vignette], src = L[p.video];
    const peut = rx.manque.length === 0 && p.libres.length > 0;
    let h = '<article class="rx-pub"><div class="rx-pub-tete">' + (img ? '<img src="' + esc(img) + '" alt="" loading="lazy">' : '<span class="rx-sans-image"></span>') +
      '<div><strong>' + esc(p.nom) + '</strong><br><span class="doux petit">' + esc(p.angle || '') + (p.duree ? ' · ' + String(p.duree).replace('.', ',') + ' s' : '') + '</span>' +
      '<span class="video-actions">' + (src ? '<a class="mini" href="' + esc(src) + '" download="' + esc((b.slug || 'pub') + '-' + p.n + '.mp4') + '" target="_blank" rel="noopener">MP4</a>' : '') +
      (p.textes ? '<button type="button" class="mini" data-action="rx-reecrire" data-cle="' + esc(p.cle) + '">Faire réécrire par Yann</button>' : '') +
      (peut ? '<button type="button" class="mini fort" data-action="rx-maintenant" data-cle="' + esc(p.cle) + '">Publier maintenant</button>' : '') + '</span></div></div>';
    if (!p.textes) return h + '<p class="petit doux">Pas encore de textes pour cette pub.</p></article>';
    return h + '<div class="rx-textes">' + Object.keys(rx.noms).map((k) => rxTexte(b, p, k)).join('') + '</div></article>';
  }
  function rxPost(b, p) {
    const rx = b.reseaux, tz = rx.reglage.fuseau, pub = rx.pubs.find((x) => x.cle === p.cle);
    const lignes = p.reseaux.map((k) => {
      const res = (p.resultats || {})[k], st = (p.stats || {})[k];
      const chiffres = st ? [st.vues != null ? milliers(st.vues) + ' vues' : null, st.likes != null ? milliers(st.likes) + ' j\'aime' : null, st.commentaires != null ? milliers(st.commentaires) + ' com.' : null, st.partages != null ? milliers(st.partages) + ' partages' : null, st.enregistrements ? milliers(st.enregistrements) + ' enreg.' : null].filter(Boolean).join(' · ') : '';
      return '<li><span class="rx-nom">' + esc(RX_COURT[k]) + '</span>' + (res ? (res.ok ? (res.lien ? '<a href="' + esc(res.lien) + '" target="_blank" rel="noopener">Voir la publication</a>' : '<span class="doux">publiée</span>') + (chiffres ? '<span class="rx-chiffres">' + esc(chiffres) + '</span>' : (p.publie_le ? '<span class="doux petit">' + (p.service === 'woopsocial' ? 'chiffres dans la journée (WoopSocial les relève une fois par jour)' : 'chiffres une heure après la sortie') + '</span>' : '')) : '<span class="rouge-texte">' + esc(res.message || 'refusée') + '</span>') : '<span class="doux">' + (p.etat === 'envoi' ? 'en route…' : p.etat === 'programmee' ? 'en attente' : '') + '</span>') + '</li>';
    }).join('');
    return '<article class="rx-post"><div class="rx-post-tete"><span class="pill ' + RX_COULEUR[p.etat] + '">' + esc(RX_ETAT[p.etat] || p.etat) + '</span><strong>' + esc(pub ? pub.nom : p.nom || 'Pub ' + p.pub) + '</strong><span class="doux petit">' + esc(quandFuseau(p.prevu_le, tz)) + ' (heure de ' + esc(villeFuseau(tz)) + ')' + (p.par === 'yann' ? ' · programmée par Yann' : '') + '</span>' +
      (p.etat === 'programmee' ? '<button type="button" class="mini" data-action="rx-annuler" data-post="' + esc(p.id) + '">Annuler</button>' : '') + '</div>' +
      (p.note ? '<p class="petit doux">' + esc(p.note) + '</p>' : '') + (p.etat === 'annulee' || (p.etat === 'erreur' && !Object.keys(p.resultats || {}).length) ? '<p class="petit ' + (p.etat === 'erreur' ? 'rouge-texte' : 'doux') + '">' + esc(p.erreur || '') + '</p>' : '<ul class="rx-resultats">' + lignes + '</ul>') + '</article>';
  }
  function panneauReseaux(b) {
    const rx = b.reseaux;
    if (!rx) return attenteEquipe('Yann arrive.');
    const tz = rx.reglage.fuseau;
    let h = '<div class="reseaux"><p class="surtitre">Les réseaux</p><p class="petit doux">Yann écrit le texte de chaque réseau, publie les pubs de Kenza à la bonne heure et relève leurs chiffres. Rien ne part sans ton clic, sauf si tu allumes le mode automatique.</p>';
    if (!rx.pubs.length) return h + '<div class="vide"><p>Aucune pub montée pour l\'instant : prépare-les dans l\'onglet Vidéos, Yann prend le relais ensuite.</p></div>' + rxReglage(b) + blocTiktokShop(b) + '</div>';
    if (rx.en_cours) h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Yann</strong> publie : l\'envoi part chez ' + esc(rx.noms_services[rx.service]) + ', puis chaque réseau confirme (une à trois minutes).</p></div>';
    h += rxReglage(b);
    // le calendrier que Yann propose, et le clic de Louis
    const sansTextes = rx.pubs.some((p) => !p.textes);
    if (sansTextes) h += '<div class="rx-bloc"><h3 class="titre-bloc">Les textes</h3><p class="petit">Yann écrit un texte par réseau pour chaque pub (environ 0,05 $ d\'IA pour la série).</p><div class="video-actions"><button type="button" class="btn noir" data-action="rx-ecrire">Écrire les textes</button></div></div>';
    if (rx.proposition.length) {
      h += '<div class="rx-bloc"><h3 class="titre-bloc">Le calendrier proposé</h3><ol class="rx-calendrier">' + rx.proposition.map((x) => { const p = rx.pubs.find((y) => y.cle === x.cle); return '<li><strong>' + esc(quandFuseau(x.prevu_le, tz)) + '</strong><span>' + esc(p ? p.nom : 'Pub ' + x.n) + '</span><span class="doux petit">' + x.reseaux.map((k) => RX_COURT[k]).join(', ') + '</span></li>'; }).join('') + '</ol>' +
        '<p class="petit doux">Heure de ' + esc(villeFuseau(tz)) + '. Une pub par jour, tous tes réseaux en même temps. Tu peux annuler chaque publication jusqu\'à son heure.</p>' +
        (rx.manque.length ? '<p class="petit rouge-texte">' + esc(rx.manque[0]) + '</p>' : '<div class="video-actions"><button type="button" class="btn noir" data-action="rx-programmer">Programmer ' + (rx.proposition.length > 1 ? 'ces ' + rx.proposition.length + ' publications' : 'cette publication') + '</button></div>') + '</div>';
    } else if (!rx.manque.length && !rx.attente) h += '<div class="rx-bloc"><p class="petit">Toutes les pubs montées sont sorties sur tes réseaux. Pour continuer à publier, demande une nouvelle série à Kenza : elle écrira avec les chiffres de celle-ci.</p><div class="video-actions"><button type="button" class="btn" data-action="refaire" data-etape="videos">Demander une nouvelle série</button></div></div>';
    else if (rx.manque.length) h += '<p class="petit rouge-texte">' + esc(rx.manque[0]) + '</p>';
    // les publications, des plus récentes aux plus anciennes
    if (rx.posts.length) h += '<h3 class="titre-bloc">Les publications</h3><div class="rx-posts">' + rx.posts.map((p) => rxPost(b, p)).join('') + '</div>';
    // le bilan : ce que les réseaux ont rendu, et ce qu'ils ont amené à la boutique
    const bl = rx.bilan, vis = rx.visites || {};
    if (bl.pubs.length) {
      h += '<h3 class="titre-bloc">Le bilan</h3><div class="rx-bilan"><div><span class="rx-grand">' + milliers(bl.total.vues) + '</span><span class="doux petit">vues</span></div><div><span class="rx-grand">' + milliers(bl.total.likes) + '</span><span class="doux petit">j\'aime</span></div><div><span class="rx-grand">' + milliers(bl.total.commentaires) + '</span><span class="doux petit">commentaires</span></div><div><span class="rx-grand">' + milliers(bl.total.partages) + '</span><span class="doux petit">partages</span></div><div><span class="rx-grand">' + milliers(Object.values(vis).reduce((s, x) => s + x, 0)) + '</span><span class="doux petit">visites de la boutique (30 j)</span></div></div>' +
        '<div class="rx-table-cadre"><table class="rx-table"><thead><tr><th>Réseau</th><th>Sorties</th><th>Vues</th><th>J\'aime</th><th>Visites amenées</th></tr></thead><tbody>' + Object.keys(rx.noms).filter((k) => bl.reseaux[k] || vis[k]).map((k) => { const x = bl.reseaux[k] || {}; return '<tr><td>' + esc(RX_COURT[k]) + '</td><td>' + (x.sorties || 0) + '</td><td>' + milliers(x.vues || 0) + '</td><td>' + milliers(x.likes || 0) + '</td><td>' + milliers(vis[k] || 0) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
        (bl.pubs.length > 1 ? '<p class="petit">La pub qui marche le mieux : <strong>' + esc(bl.pubs[0].nom || 'Pub ' + bl.pubs[0].pub) + '</strong> (' + milliers(bl.pubs[0].vues) + ' vues). Kenza en tiendra compte pour la série suivante.</p>' : '');
    }
    // les liens de bio, marqués pour compter les visites de chaque réseau
    if (rx.bio) h += '<h3 class="titre-bloc">Le lien à mettre dans chaque bio (une fois)</h3><p class="petit doux">Sur TikTok, Instagram et YouTube, le lien d\'une légende ne se clique pas : c\'est celui de la bio qui amène les clients. Ces liens sont marqués, la boutique compte ainsi les visites de chaque réseau.</p><ul class="rx-bio">' + Object.keys(rx.noms).map((k) => '<li><span class="rx-nom">' + esc(RX_COURT[k]) + '</span><code>' + esc(rx.bio[k]) + '</code><button type="button" class="mini" data-action="copier" data-texte="' + esc(rx.bio[k]) + '">Copier</button></li>').join('') + '</ul>';
    // les pubs et le texte de chaque réseau (aussi pour publier à la main)
    h += '<h3 class="titre-bloc">Les pubs et leurs textes</h3>' + rx.pubs.map((p) => rxPub(b, p)).join('');
    return h + blocTiktokShop(b) + '</div>';
  }
  // TikTok Shop : la boutique face à ses règles (relevées à une date, sources à l'appui), et la marge commission prise
  const TT_NIVEAU = { ok: ['vert', 'OK'], attention: ['jaune', 'À voir'], bloquant: ['rouge', 'Bloque'] };
  // ce que l'équipe coûte vraiment : la moyenne des boutiques déjà faites (une maison compte à part), sinon l'estimation
  function coutsIa() {
    const faites = (S.d.boutiques || []).filter((x) => x.genre !== 'maison' && !x.maison_id && Number(x.cout_usd) >= 0.5 && ['fabrication', 'erreur'].indexOf(x.statut) < 0);
    const moy = faites.length ? faites.reduce((t, x) => t + Number(x.cout_usd), 0) / faites.length : 0;
    return (faites.length ? (faites.length > 1 ? 'Tes boutiques ont coûté en moyenne ' : 'Ta boutique a coûté ') + dollars(moy) + ' d\'IA' + (faites.length > 1 ? ' chacune' : '') + ' (recherches web comprises)' : 'Une boutique complète coûte environ 2 à 5 $ d\'IA (recherches web comprises)') + ', un radar environ 1 $.';
  }
  function blocTiktokShop(b) {
    const t = b.tiktok_shop;
    if (!t) return '';
    const m = t.marge;
    return '<div class="rx-bloc tt-shop"><h3 class="titre-bloc">Vendre sur TikTok Shop ' + (t.pret ? '<span class="pill vert">Prête</span>' : t.bloquants ? '<span class="pill rouge">' + t.bloquants + ' point' + (t.bloquants > 1 ? 's' : '') + ' bloque' + (t.bloquants > 1 ? 'nt' : '') + '</span>' : '<span class="pill jaune">À vérifier</span>') + '</h3>' +
      '<p class="petit doux">La boutique dans TikTok : le client achète sans quitter la vidéo. Le Comptoir ne peut pas y créer la fiche (TikTok n\'ouvre pas son API) : tu la crées dans le <a href="' + esc(t.seller_center) + '" target="_blank" rel="noopener noreferrer">Seller Center</a> avec les textes, les photos et les vidéos de la boutique. Règles relevées le ' + esc(t.releve) + ' : TikTok peut les changer.</p>' +
      '<ul class="tt-points">' + t.points.map((x) => '<li><span class="pill ' + TT_NIVEAU[x.niveau][0] + '">' + TT_NIVEAU[x.niveau][1] + '</span><span class="petit">' + esc(x.texte) + '</span></li>').join('') + '</ul>' +
      (m ? '<div class="fiche">' + [['Prix', eur(m.prix)], ['Commission TikTok (' + Math.round(m.taux * 100) + ' %' + (t.famille ? ', ' + esc(t.famille) : '') + ')', '− ' + eur(m.commission)], ['Reste par vente', '<strong class="mono">' + eur(m.marge) + '</strong>'], ['Sur ta boutique (Stripe)', eur(m.comptoir)], ['Les 60 premiers jours (4 %, sous conditions)', eur(m.nouveau)]].map(([x, y]) => '<div class="fiche-ligne"><span class="doux">' + x + '</span><span>' + y + '</span></div>').join('') + '</div><p class="petit doux">Avant pub, et avant la commission d\'un créateur affilié quand c\'est lui qui fait la vente (le taux que tu fixes, souvent 10 à 20 %).</p>' : '') +
      '<details class="groupe"><summary>Sources</summary><ul class="petit">' + t.sources.map((x) => '<li><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.titre) + '</a></li>').join('') + '</ul></details></div>';
  }
  async function rxRegler(patch, message) {
    if (!S.b) return;
    try { const r = await agir('reseaux_regler', { id: S.b.id, reglage: patch }); S.sale = false; appliquer(r.boutique); if (message) toast(message, 'ok'); }
    catch (x) { toast(x.message, 'ko'); majPanneau(); }
  }
  async function suivreReseaux() {
    const b = S.b;
    if (!b || !(b.reseaux || {}).en_cours || S.pompeReseaux) return;
    const id = b.id;
    S.pompeReseaux = true;
    try {
      while (S.b && S.b.id === id && S.vue === 'boutiques' && (S.b.reseaux || {}).en_cours) {
        await attendre(10000);
        if (!S.b || S.b.id !== id) break;
        const r = await agir('reseaux_avancer', { id }).catch(() => null);
        if (r && r.boutique && S.b && S.b.id === id) appliquer(r.boutique);
      }
    } finally { S.pompeReseaux = false; }
  }

  /* ── les vraies vidéos du produit : déposées par Louis, dérushées par l'usine, regardées par Kenza ── */
  const ETAT_CLIP = { depose: 'En attente de l\'usine', usine: 'À l\'usine (mise au propre, scènes)', regard: 'Kenza regarde les scènes' };
  function blocRushes(b) {
    const r = b.rushes || { clips: [], places: 8, max_mo: 49, utiles: 0 }, L = b.liens || {}, me = S.d.moi, env = S.envoiVideos && S.envoiVideos.id === b.id ? S.envoiVideos : null;
    const pl = (b.videos || {}).plan, t = (b.videos || {}).tournage;
    let h = '<div class="formulaire rushes"><h3 class="titre-bloc">Tes vraies vidéos du produit</h3>' +
      '<p class="petit doux">Filme le produit avec ton téléphone (en main, en usage, le déballage) ou dépose les vidéos que ton fournisseur t\'a données. L\'usine les met au propre, Kenza regarde chaque scène et monte ses pubs avec les meilleures : rien ne vend mieux que le vrai produit filmé pour de vrai.</p>';
    if (!me.usine) h += '<div class="bandeau jaune"><p>L\'usine n\'est pas branchée (jeton GitHub de la tour) : les vidéos ne peuvent pas encore être dérushées.</p></div>';
    // les vidéos déjà là
    if (r.clips.length) h += '<div class="clips">' + r.clips.map((c) => {
      const utiles = (c.scenes || []).filter((x) => x.utilisable).length;
      const tete = '<div class="clip-tete"><strong>' + esc(c.nom) + '</strong>' +
        (c.etat === 'pret' ? '<span class="pill ' + (utiles ? 'vert' : 'jaune') + '">' + (utiles ? utiles + ' scène' + (utiles > 1 ? 's' : '') + ' utile' + (utiles > 1 ? 's' : '') + ' sur ' + c.scenes.length : 'aucune scène utile') + '</span>' : c.etat === 'erreur' ? '<span class="pill rouge">Arrêtée</span>' : '<span class="pill bleu"><span class="pulse" aria-hidden="true"></span>' + esc(ETAT_CLIP[c.etat] || c.etat) + '</span>') +
        (c.meta ? '<span class="doux petit">' + String(c.meta.duree).replace('.', ',') + ' s · ' + c.meta.largeur + ' x ' + c.meta.hauteur + (c.meta.hdr ? ' · HDR converti' : '') + (c.meta.portrait ? '' : ' · horizontale, recadrée au centre dans les pubs') + (c.meta.coupee ? ' · coupée à 2 minutes' : '') + '</span>' : '') +
        '<button type="button" class="mini" data-action="rushes-supprimer" data-clip="' + esc(c.id) + '">Supprimer</button></div>';
      const err = c.erreur ? '<p class="petit rouge-texte">' + esc(c.erreur) + '</p>' : '';
      const scenes = (c.scenes || []).length ? '<div class="scenes">' + c.scenes.map((x) => '<figure class="scene' + (x.utilisable ? '' : ' ecartee') + '">' +
        (c.video && L[c.video] ? '<a href="' + esc(L[c.video]) + '#t=' + x.t0 + ',' + x.t1 + '" target="_blank" rel="noopener" title="Voir la scène">' : '<span>') + (x.vignette && L[x.vignette] ? '<img src="' + esc(L[x.vignette]) + '" alt="" loading="lazy">' : '') + '<b>' + x.n + '</b>' + (c.video && L[c.video] ? '</a>' : '</span>') +
        '<figcaption class="petit">' + (x.montre ? esc(x.montre) : '<span class="doux">pas encore regardée</span>') + '<br><span class="doux">' + String(Math.round((x.t1 - x.t0) * 10) / 10).replace('.', ',') + ' s' + (x.genre ? ' · ' + esc(x.genre) : '') + (x.note != null ? ' · ' + x.note + '/10' : '') + '</span>' +
        (x.pourquoi && x.montre ? '<br><span class="rouge-texte">Écartée : ' + esc(x.pourquoi) + '</span>' : '') + (x.utilisable && x.visage ? '<br><span class="doux">Un visage est reconnaissable : il te faut l\'accord de la personne.</span>' : '') + '</figcaption></figure>').join('') + '</div>' : '';
      return '<article class="clip">' + tete + err + scenes + '</article>';
    }).join('') + '</div>';
    if (r.clips.some((c) => c.etat === 'erreur')) h += '<div class="video-actions"><button type="button" class="btn petit" data-action="rushes-relancer">Relancer les vidéos arrêtées</button></div>';
    // l'envoi en cours
    if (env) h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Envoi</strong> ' + env.fichiers.map((f) => esc(f.nom) + ' ' + (f.erreur ? '(' + esc(f.erreur) + ')' : f.pct + ' %')).join(' · ') + '</p></div>';
    // le dépôt
    else if (r.places > 0) h += '<label class="case-droits petit"><input type="checkbox" data-droits-videos' + (S.droitsVideos ? ' checked' : '') + '><span>Ces vidéos sont à moi, ou mon fournisseur m\'autorise à les utiliser dans mes pubs.</span></label>' +
      '<label class="depot' + (S.droitsVideos ? '' : ' inactif') + '" tabindex="0" data-depot-videos><input type="file" accept="video/mp4,video/quicktime,.mp4,.mov" multiple hidden data-videos' + (S.droitsVideos ? '' : ' disabled') + '><strong>Dépose tes vidéos ici</strong><span class="doux petit">MP4 ou MOV, ' + r.max_mo + ' Mo au plus chacune (environ 40 s en 1080p), encore ' + r.places + ' place' + (r.places > 1 ? 's' : '') + '. Le mieux : vertical, 5 à 30 secondes, sans texte incrusté ni musique.</span></label>';
    else h += '<p class="petit doux">Huit vidéos au plus : supprime celles qui ne servent pas pour en déposer d\'autres.</p>';
    // la suite : Kenza réécrit avec ces scènes
    const utilise = pl && (pl.banque || []).some((p) => p.source === 'video');
    if (r.utiles && pl && !utilise && !(t && (t.etat === 'tournage' || t.etat === 'montage'))) h += '<div class="devis-videos"><div><p class="surtitre">' + r.utiles + ' scène' + (r.utiles > 1 ? 's' : '') + ' prête' + (r.utiles > 1 ? 's' : '') + ' à monter</p><p class="petit doux">Les pubs actuelles ont été écrites sans tes vidéos. Kenza peut les réécrire en ouvrant sur tes vraies images (environ 0,10 $ d\'IA, puis le devis voix et musique habituel).</p></div><div class="video-actions"><button type="button" class="btn noir" data-action="refaire" data-etape="videos">Réécrire les pubs avec mes vidéos</button></div></div>';
    else if (r.utiles && !pl) h += '<p class="petit doux">' + r.utiles + ' scène' + (r.utiles > 1 ? 's' : '') + ' prête' + (r.utiles > 1 ? 's' : '') + ' : Kenza s\'en servira pour écrire les pubs, une fois la boutique en ligne.</p>';
    return h + '</div>';
  }
  // L'envoi : chaque vidéo part droit dans le stockage (lien signé), avec sa progression ; puis la tour les prend
  function envoyerFichier(url, fichier, type, suivi) {
    return new Promise((ok, ko) => {
      const x = new XMLHttpRequest();
      x.open('PUT', url);
      x.setRequestHeader('Content-Type', type);
      x.setRequestHeader('x-upsert', 'true');
      x.upload.onprogress = (e) => { if (e.lengthComputable) suivi(Math.round((e.loaded / e.total) * 100)); };
      x.onload = () => (x.status >= 200 && x.status < 300 ? ok() : ko(new Error('envoi refusé (' + x.status + ')')));
      x.onerror = () => ko(new Error('connexion coupée pendant l\'envoi'));
      x.send(fichier);
    });
  }
  async function deposerVideos(liste) {
    const b = S.b;
    if (!b || S.envoiVideos) return;
    const fichiers = Array.from(liste || []).filter((f) => f && f.size);
    if (!fichiers.length) return;
    if (!S.droitsVideos) { toast('Coche d\'abord la case sur tes droits.', 'ko'); return; }
    const typeDe = (f) => (/quicktime/.test(f.type) || /\.mov$/i.test(f.name) ? 'video/quicktime' : /mp4/.test(f.type) || /\.mp4$/i.test(f.name) ? 'video/mp4' : f.type || 'inconnu');
    let r;
    try { r = await agir('rushes_envoi', { id: b.id, droits: true, fichiers: fichiers.map((f) => ({ nom: f.name, taille: f.size, type: typeDe(f) })) }); }
    catch (x) { toast(x.message, 'ko'); return; }
    const env = S.envoiVideos = { id: b.id, fichiers: r.envois.map((e) => ({ nom: e.nom, pct: 0 })) };
    const peindre = () => { if (S.b && S.b.id === b.id && S.onglet === 'videos') majPanneau(); };
    peindre();
    const faits = [];
    let dernier = 0;
    for (let i = 0; i < r.envois.length; i++) {
      const e = r.envois[i];
      try {
        await envoyerFichier(e.url, fichiers[i], e.type, (pct) => { env.fichiers[i].pct = pct; if (Date.now() - dernier > 400) { dernier = Date.now(); peindre(); } });
        env.fichiers[i].pct = 100; faits.push({ id: e.id, chemin: e.chemin, nom: e.nom });
      } catch (x) { env.fichiers[i].erreur = x.message; }
      peindre();
    }
    try {
      if (faits.length) {
        const x = await agir('rushes_ajouter', { id: b.id, clips: faits });
        S.envoiVideos = null;
        if (S.b && S.b.id === b.id) appliquer(x.boutique);
        (x.refus || []).forEach((m) => toast(m, 'ko'));
        if (x.ajoutees) toast(x.ajoutees + ' vidéo' + (x.ajoutees > 1 ? 's' : '') + ' à l\'usine : quelques minutes', 'ok');
      } else { S.envoiVideos = null; peindre(); toast('Aucune vidéo n\'est partie.', 'ko'); }
    } catch (x) { S.envoiVideos = null; peindre(); toast(x.message, 'ko'); }
    suivreRushes();
  }
  // le dérushage avance tant que la page le regarde (sinon le passage régulier)
  async function suivreRushes() {
    const b = S.b;
    if (!b || !(b.rushes || {}).en_cours || S.pompeRushes) return;
    const id = b.id;
    S.pompeRushes = true;
    try {
      while (S.b && S.b.id === id && S.vue === 'boutiques' && (S.b.rushes || {}).en_cours) {
        await attendre(12000);
        if (!S.b || S.b.id !== id) break;
        const r = await agir('rushes_avancer', { id }).catch(() => null);
        if (r && r.boutique && S.b && S.b.id === id) { appliquer(r.boutique); if (r.note) { toast(r.note, 'ko'); break; } }
      }
    } finally { S.pompeRushes = false; }
  }

  /* ── le studio 3D d'Élise : le vrai produit reconstruit en 3D, vérifié, puis les rendus studio de l'usine ── */
  const ETAT3D = { a_refaire: 'repart de zéro', vues: 'choisit les meilleures photos', modele: 'reconstruit le produit en 3D à partir de ses photos (fal, 2 à 5 minutes)', usine: 'fait les rendus studio à l\'usine (10 à 25 minutes, selon la machine du jour)', verifier: 'compare le modèle 3D aux vraies photos' , a_retoucher: 'va repeindre le modèle d\'après la vraie photo', retouche: 'repeint le modèle d\'après la vraie photo (fal, 1 à 3 minutes)' };
  const ANGLE3D = { face: 'face', trois_quarts: 'trois-quarts', droite: 'droite', gauche: 'gauche', dos: 'dos', dessus: 'dessus' };
  const PARTIES3D = { fixe: 'contrôle, packshots, fichiers 3D', tour: 'rotation 360°', approche: 'gros plan', revele: 'sortie du noir' };
  function panneau3d(b) {
    const m = b.modele3d, L = b.liens || {}, me = S.d.moi;
    if (!m) return attenteEquipe('Élise reconstruit le vrai produit en 3D à partir de ses photos, vérifie qu\'il leur ressemble, puis l\'usine fait les rendus studio : packshots, rotation 360°, gros plans, et le produit en 3D sur la fiche (réalité augmentée sur téléphone).');
    const f = m.fichiers || {}, v = m.verdict || {}, img = (ch) => (ch && L[ch] ? '<img src="' + esc(L[ch]) + '" alt="" loading="lazy">' : '');
    let h = '<div class="formulaire">';
    if (ETAT3D[m.etat]) {
      const parties = m.etat === 'usine' ? ' <span class="doux">' + Object.keys(PARTIES3D).map((k) => PARTIES3D[k] + ' ' + (m.parties[k] === 'ok' ? '✓' : m.parties[k] === 'echec' ? '✕' : '…')).join(' · ') + '</span>' : '';
      h += '<div class="bandeau calme"><span class="pulse" aria-hidden="true"></span><p><strong>Élise</strong> ' + esc(ETAT3D[m.etat]) + '.' + parties + '</p></div>';
    } else if (m.etat === 'pret') {
      h += '<div class="bandeau vert"><p><strong>Modèle fidèle au vrai produit' + (v.note != null ? ' (' + v.note + '/10)' : '') + '.</strong> ' + esc(v.resume || '') + (m.plans_sur_la_fiche ? ' Ses vidéos sont sur la fiche de la boutique : la rotation dans la galerie, les trois plans dans « Sous tous les angles ».' : '') + '</p></div>';
    } else if (m.etat === 'rejete') {
      // la forme est juste, les couleurs ou les matières non : Élise peut repeindre le modèle d'après la vraie photo
      if (m.retouchable) h += '<div class="devis-videos"><div><p class="surtitre">Repeindre le modèle</p><p class="petit doux">La silhouette est la bonne : ce sont les couleurs, les matières ou les marquages qui manquent. Élise repeint le modèle d\'après la vraie photo (environ ' + dollars((m.prix_retouche || 0.3) + 0.05) + ' sur ton budget IA du jour), l\'usine refait les rendus (gratuit) et le contrôle recommence. Fidèle, ses vidéos vont sur la fiche de la boutique.</p></div>' +
        (!me.fal ? '<p class="petit rouge-texte">Il faut la clé fal (studio, Réglages, Connexions).</p>' : '<div class="video-actions"><button type="button" class="btn principal" data-action="modele3d-retoucher">Repeindre le modèle</button></div>') + '</div>';
      else if (m.pourquoi_pas_retouche && m.retouche) h += '<p class="petit doux">Déjà repeint une fois (' + (m.retouche.avant && m.retouche.avant.note != null ? m.retouche.avant.note + '/10 avant' : 'sans changer assez') + ') : pour aller plus loin, il faut plus de photos du produit (l\'échantillon reçu, photographié de face, de côté et de dos, déposé dans l\'onglet Photos), puis « Refaire le modèle 3D ».</p>';
      h += '<div class="bandeau jaune"><p><strong>Modèle écarté' + (v.note != null ? ' (' + v.note + '/10)' : '') + ' :</strong> il ne ressemblait pas assez au vrai produit, il n\'est utilisé nulle part. ' + esc(v.resume || '') + '</p>' + ((v.ecarts || []).length ? '<ul class="petit">' + v.ecarts.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') + '<p class="petit doux">Le plus efficace : ajouter des photos nettes du produit sous d\'autres angles (onglet Photos), puis refaire.</p></div>';
    } else if (m.etat === 'impossible') {
      h += '<div class="bandeau jaune"><p>' + esc(m.raison || 'Pas de modèle 3D pour ce produit.') + '</p></div>';
    } else if (m.etat === 'erreur') {
      h += '<div class="bandeau rouge"><p>' + esc(m.erreur || 'Le studio 3D s\'est arrêté.') + '</p></div>';
    }
    // le produit en 3D, à tourner du doigt (le même fichier que la fiche produit)
    if (m.etat === 'pret' && m.web && m.web.glb && L[m.web.glb.chemin]) h += '<div class="visionneuse-3d" data-cle="' + esc(m.web.glb.chemin) + '" data-glb="' + esc(L[m.web.glb.chemin]) + '"' + (m.web.usdz && L[m.web.usdz.chemin] ? ' data-usdz="' + esc(L[m.web.usdz.chemin]) + '"' : '') + ' data-poster="' + esc(L[(f.packs || [])[0]] || '') + '"><span class="doux petit">Chargement du modèle…</span></div>' +
      '<p class="petit doux centre">Le modèle de la fiche produit : ' + (m.web.glb.taille ? Math.round(m.web.glb.taille / 1024) + ' Ko' : '') + (m.web.usdz ? ', avec sa version iPhone pour la réalité augmentée' : '') + '.</p>';
    // les vraies photos à côté des rendus de contrôle : c'est ce que le contrôle a comparé
    const ctrl = ['face', 'droite', 'dos', 'gauche', '34'].filter((k) => (f.controle || {})[k]);
    if ((m.vues || []).length || ctrl.length) h += '<h3 class="titre-bloc">Les vraies photos, et le modèle 3D sous les mêmes angles</h3><div class="comparaison-3d"><div><p class="surtitre">Les photos utilisées</p><div class="vignettes-3d">' + (m.vues || []).map((x) => '<figure>' + img(x.chemin) + '<figcaption class="petit doux">' + esc(ANGLE3D[x.angle] || x.angle || '') + '</figcaption></figure>').join('') + '</div></div>' +
      (ctrl.length ? '<div><p class="surtitre">Le modèle 3D (rendus de contrôle)</p><div class="vignettes-3d">' + ctrl.map((k) => '<figure>' + img(f.controle[k]) + '<figcaption class="petit doux">' + esc(k === '34' ? 'trois-quarts' : k) + '</figcaption></figure>').join('') + '</div></div>' : '') + '</div>';
    if ((f.packs || []).length) h += '<h3 class="titre-bloc">Les packshots studio</h3><div class="packs-3d">' + f.packs.map((ch) => '<figure>' + img(ch) + (L[ch] ? '<a class="mini" href="' + esc(L[ch]) + '" target="_blank" rel="noopener" download>JPG</a>' : '') + '</figure>').join('') + '</div>' +
      '<p class="petit doux">' + (m.etat === 'pret' ? 'Ajoutés à la galerie de la boutique (onglet Photos, où tu peux les écarter).' : 'Ajoutés à la galerie seulement si le modèle est validé.') + '</p>';
    const plans = Object.keys(f.plans || {});
    if (plans.length) h += '<h3 class="titre-bloc">' + (m.etat === 'pret' ? 'Les plans animés : sur la fiche de la boutique et dans les pubs de Kenza' : 'Les plans animés : pas utilisés tant que le modèle n\'est pas fidèle') + '</h3><div class="videos-grille">' + plans.map((k) => { const p = f.plans[k]; return '<figure class="video-carte"><div class="video-cadre">' + (L[p.video] ? '<video src="' + esc(L[p.video]) + '"' + (L[p.vignette] ? ' poster="' + esc(L[p.vignette]) + '"' : '') + ' controls playsinline muted loop preload="none"></video>' : '') + '</div><figcaption><strong>' + esc(PARTIES3D[k] || k) + '</strong><span class="doux petit">' + (p.duree ? String(p.duree).replace('.', ',') + ' s' : '') + '</span>' + (L[p.video] ? '<span class="video-actions"><a class="mini" href="' + esc(L[p.video]) + '" target="_blank" rel="noopener" download>MP4</a></span>' : '') + '</figcaption></figure>'; }).join('') + '</div>';
    // refaire
    if (!ETAT3D[m.etat] || m.etat === 'a_refaire') {
      const manque = !me.fal ? 'Il faut la clé fal (studio, Réglages, Connexions).' : !me.usine ? 'L\'usine n\'est pas branchée (jeton GitHub de la tour).' : '';
      h += '<div class="devis-videos"><div><p class="surtitre">Refaire le modèle</p><p class="petit doux">Une nouvelle reconstruction à partir des photos gardées : environ ' + dollars(m.prix || 1.2) + ' chez fal sur ton budget IA du jour, puis les rendus à l\'usine (gratuit). Le contrôle de fidélité recommence aussi.</p></div>' +
        (manque ? '<p class="petit rouge-texte">' + esc(manque) + '</p>' : '<div class="video-actions"><button type="button" class="btn" data-action="modele3d-refaire">Refaire le modèle 3D</button></div>') + '</div>';
    }
    return h + '</div>';
  }
  // model-viewer (servi par la tour, le même que celui des boutiques), chargé la première fois qu'on ouvre l'onglet ;
  // le même élément est gardé d'un rafraîchissement à l'autre pour ne pas perdre la rotation en cours
  let mvPret = null;
  function montrerModele3d(b) {
    const z = $('.visionneuse-3d');
    if (!z) return;
    const cle = z.dataset.cle;
    if (S.mv3d && S.mv3d.cle === cle) { z.innerHTML = ''; z.appendChild(S.mv3d.el); return; }
    // (la géométrie des modèles est compressée : model-viewer active son décodeur intégré après ce petit script)
    mvPret = mvPret || import('/api/comptoir?op=mv&v=4.4.0').then(() => { const C = customElements.get('model-viewer'); if (C && !C.meshoptDecoderLocation) C.meshoptDecoderLocation = '/api/comptoir?op=meshopt'; });
    mvPret.then(() => {
      if (!z.isConnected) return;
      const el = document.createElement('model-viewer');
      el.setAttribute('src', z.dataset.glb);
      if (z.dataset.usdz) el.setAttribute('ios-src', z.dataset.usdz);
      if (z.dataset.poster) el.setAttribute('poster', z.dataset.poster);
      ['camera-controls', 'auto-rotate', 'ar'].forEach((a) => el.setAttribute(a, ''));
      el.setAttribute('ar-modes', 'webxr scene-viewer quick-look');
      el.setAttribute('shadow-intensity', '1'); el.setAttribute('environment-image', 'neutral'); el.setAttribute('alt', (b.nom || 'Le produit') + ' en 3D');
      z.innerHTML = ''; z.appendChild(el);
      S.mv3d = { cle, el };
    }).catch(() => { z.innerHTML = '<span class="doux petit">La visionneuse 3D n\'a pas pu se charger.</span>'; mvPret = null; });
  }
  // la reconstruction avance tant que la page la regarde (hors fabrication : refaite depuis l'onglet)
  // les films en route : ils avancent pendant que Louis regarde la boutique
  async function suivreFilms() {
    const b = S.b;
    const actif = (x) => !!x && (x.films || []).some((f) => FILMS_ACTIFS.indexOf(f.etat) >= 0);
    if (!b || !actif(b.films) || S.pompeFilms) return;
    const id = b.id;
    S.pompeFilms = true;
    try {
      while (S.b && S.b.id === id && S.vue === 'boutiques' && actif(S.b.films)) {
        await attendre(20000);
        if (!S.b || S.b.id !== id) break;
        const r = await agir('films_avancer', { id }).catch(() => null);
        if (r && r.boutique && S.b && S.b.id === id) appliquer(r.boutique);
      }
    } finally { S.pompeFilms = false; }
  }
  async function suivre3d() {
    const b = S.b, m = b && b.modele3d;
    const actif = (x) => x && ['vues', 'modele', 'usine', 'verifier', 'a_refaire', 'a_retoucher', 'retouche'].indexOf(x.etat) >= 0;
    if (!actif(m) || b.prochaine === 'rendus' || b.statut === 'fabrication' || S.pompe3d) return;
    const id = b.id;
    S.pompe3d = true;
    try {
      while (S.b && S.b.id === id && S.vue === 'boutiques' && actif(S.b.modele3d)) {
        await attendre(S.b.modele3d.etat === 'usine' ? 30000 : 15000);
        if (!S.b || S.b.id !== id) break;
        const r = await agir('modele3d_avancer', { id }).catch(() => null);
        if (r && r.boutique && S.b && S.b.id === id) appliquer(r.boutique);
      }
    } finally { S.pompe3d = false; }
  }

  // la préparation (voix, musique, montage) avance tant que la page la regarde (sinon le passage régulier, toutes les 5 minutes)
  async function suivreVideos() {
    const b = S.b, t = b && (b.videos || {}).tournage;
    if (!t || (t.etat !== 'tournage' && t.etat !== 'montage') || S.videosPompe) return;
    const id = b.id;
    S.videosPompe = true;
    try {
      while (S.b && S.b.id === id && S.vue === 'boutiques') {
        const x = (S.b.videos || {}).tournage;
        if (!x || (x.etat !== 'tournage' && x.etat !== 'montage')) break;
        await attendre(x.etat === 'montage' ? 15000 : 6000);
        if (!S.b || S.b.id !== id) break;
        const r = await agir('videos_avancer', { id }).catch(() => null);
        if (r && r.boutique && S.b && S.b.id === id) appliquer(r.boutique);
      }
    } finally { S.videosPompe = false; }
  }

  /* ── le radar d'Inès : les produits qui se vendent, avec leurs chiffres ── */
  // le bureau des tendances : trois cellules, le même calcul derrière
  const RADAR_CELLULES = [
    ['demande', 'La demande qui existe', 'Inès', 'Ce qui se vend et monte en ce moment : TikTok, Amazon, AliExpress, Google.'],
    ['niches', 'Les niches cachées', 'Jade', 'Des communautés passionnées que personne ne sert bien : un métier, une passion, une situation de vie.'],
    ['creer', 'La demande à créer', 'Oscar', 'Des produits dont l\'envie naît d\'une idée : un effet qui se voit, un rituel nouveau, un usage détourné.']
  ];
  function vueRadar() {
    const m = S.d.moi;
    return '<div class="page radar"><div class="page-tete"><h1>Le bureau des tendances</h1><p class="doux">Trois cellules cherchent des produits, chacune à sa façon, et construisent une niche autour de chacun ; la tour calcule tout : coût rendu en France, marge, coût par vente maximum, ROAS de rentabilité, score sur 100.' + (m.cj ? ' Avec ta clé CJ, les trois meilleurs ont leur vrai prix fournisseur.' : ' <a href="#/reglages">Branche CJ</a> pour avoir les vrais prix fournisseur.') + (m.pouls ? ' Le pouls est branché : chaque produit est mesuré sur les 30 derniers jours (TikTok, pubs Meta, TikTok Shop).' : ' <a href="#/reglages">Branche le pouls</a> pour mesurer chaque produit sur les 30 derniers jours au lieu de l\'estimer.') + '</p></div>' +
      '<form data-form="radar" class="carte-blanche formulaire radar-form">' + '<fieldset class="radar-cellules"><legend class="sr">Qui cherche</legend>' + RADAR_CELLULES.map(([cle, nom, qui, txt], k) => '<label class="radar-cellule"><input type="radio" name="cellule" value="' + cle + '"' + (k === 0 ? ' checked' : '') + '><span><strong>' + nom + '</strong><small>' + qui + '</small><span class="petit doux">' + txt + '</span></span></label>').join('') + '</fieldset>' +
      '<div class="grille-3"><label class="champ"><span>Un thème (ou rien)</span><input name="theme" maxlength="200" placeholder="ex. sommeil, cuisine, animaux, sport à la maison"></label><label class="champ"><span>Prix de vente visé</span><div class="grille-2"><div class="avec-unite"><input name="prix_min" type="number" min="0" max="1000" placeholder="20"><span>€</span></div><div class="avec-unite"><input name="prix_max" type="number" min="0" max="2000" placeholder="60"><span>€</span></div></div></label><label class="champ"><span>Budget de pub</span><div class="avec-unite"><input name="budget" type="number" min="0" max="10000" value="20"><span>€ / jour</span></div></label></div>' +
      '<label class="champ"><span>À éviter</span><input name="exclure" maxlength="300" placeholder="ex. électronique, tailles, produits de beauté"></label><button class="btn noir" type="submit">Lancer la recherche</button></form><div id="idees"><div class="chargement">Chargement…</div></div></div>';
  }
  async function chargerRadar() {
    try { S.radar = (await lire('radar')).idees; } catch (x) { S.radar = []; toast(x.message, 'ko'); }
    rendreIdees();
    pomperRadar();
  }
  const SCORE_NOMS = { demande: 'Demande', marge: 'Marge', concurrence: 'Peu de concurrence', video: 'Se montre en vidéo', tendance: 'Tendance', risque: 'Peu de risques' };
  const MESURABLES = { demande: 'demande', concurrence: 'concurrence', tendance: 'tendance' };
  const nb = (v) => (v >= 1e6 ? String(Math.round(v / 1e5) / 10).replace('.', ',') + ' M' : v >= 1e4 ? Math.round(v / 1e3) + ' k' : String(v || 0).replace(/\B(?=(\d{3})+(?!\d))/g, ' '));
  const datePouls = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) : '');
  // Le pouls des 30 derniers jours d'un produit : ce qui a été mesuré, et les liens pour aller voir
  function blocPouls(p) {
    const m = p.mesure;
    if (!m) return '';
    const t = m.tiktok, pb = m.pubs, sh = m.shop, e = p.estimation || {};
    const T = { hausse: 'en hausse', stable: 'stable', baisse: 'en baisse' };
    const cases = [
      t ? '<div><span>TikTok, 30 jours</span><strong class="mono">' + nb(t.vues_total) + ' vues</strong><small>' + t.videos + ' vidéo' + (t.videos > 1 ? 's' : '') + (t.part_semaine != null && t.videos >= 6 ? ', ' + t.part_semaine + ' % cette semaine' : '') + '</small></div>' : '',
      pb ? '<div><span>Pubs Meta en France</span><strong class="mono">' + nb(pb.actives) + ' actives</strong><small>' + pb.qui_tiennent + ' depuis plus d\'un mois</small></div>' : '',
      sh ? '<div><span>TikTok Shop (US)</span><strong class="mono">' + (sh.vendus_max ? nb(sh.vendus_max) + ' vendus' : 'rien de vendu') + '</strong><small>' + (sh.produits ? sh.produits + ' fiche' + (sh.produits > 1 ? 's' : '') + (sh.prix_median_usd ? ', ' + String(sh.prix_median_usd).replace('.', ',') + ' $' : '') : 'aucune fiche') + '</small></div>' : ''
    ].filter(Boolean).join('');
    const notes = m.notes || {};
    const ecarts = [notes.demande != null && e.demande != null && notes.demande !== e.demande ? 'demande ' + e.demande + ' → ' + notes.demande : '', notes.tendance && e.tendance && notes.tendance !== e.tendance ? 'tendance ' + (T[e.tendance] || e.tendance) + ' → ' + (T[notes.tendance] || notes.tendance) : '', notes.concurrence != null && e.concurrence != null && notes.concurrence !== e.concurrence ? 'concurrence ' + e.concurrence + ' → ' + notes.concurrence : ''].filter(Boolean);
    const liens = [].concat((t && t.top || []).map((v) => '<li><a href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(v.texte || 'vidéo') + '</a> <span class="doux">' + nb(v.vues) + ' vues, ' + esc(datePouls(v.le)) + (v.auteur ? ', @' + esc(v.auteur) : '') + '</span></li>'),
      (pb && pb.exemples || []).map((x) => '<li><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">Pub de ' + esc(x.page || '?') + '</a> <span class="doux">depuis le ' + esc(datePouls(x.debut)) + (x.texte ? ' : ' + esc(x.texte) : '') + '</span></li>'),
      (sh && sh.top || []).slice(0, 2).map((x) => '<li><a href="' + esc(x.url) + '" target="_blank" rel="noopener noreferrer">' + esc(x.titre) + '</a> <span class="doux">' + nb(x.vendus) + ' vendus' + (x.prix ? ', ' + String(x.prix).replace('.', ',') + ' $' : '') + '</span></li>'));
    return '<div class="pr-pouls"><p class="petit"><strong>Le pouls des 30 derniers jours</strong> <span class="doux">mesuré le ' + esc(datePouls(m.le)) + (ecarts.length ? ' ; la tour corrige Inès : ' + esc(ecarts.join(', ')) : '') + (t && t.videos < 3 ? ' ; trop peu de vidéos du mois pour juger la demande : l\'estimation d\'Inès reste' : '') + '</span></p>' +
      (cases ? '<div class="pr-chiffres">' + cases + '</div>' : '') + (liens.length ? '<details><summary class="petit">Les vidéos, les pubs et les ventes vues</summary><ul class="petit liens-pouls">' + liens.join('') + '</ul></details>' : '') + '</div>';
  }
  function carteProduit(i, p, k) {
    const u = p.economie.unite, sc = p.economie.scenarios;
    const V = { rentable: 'vert', serre: 'jaune', difficile: 'rouge', perte: 'rouge' }[p.economie.verdict] || '';
    return '<article class="produit-radar"><div class="pr-tete"><div class="pr-score" style="--s:' + p.score.total + '"><strong>' + p.score.total + '</strong><small>/100</small></div><div><h3>' + esc(p.nom) + '</h3><p class="petit"><strong>Niche :</strong> ' + esc(p.niche) + '</p></div></div>' +
      '<p>' + esc(p.probleme || p.description || '') + '</p>' + ((p.pourquoi || []).length ? '<ul class="petit">' + p.pourquoi.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>' : '') +
      (p.communaute ? '<div class="pr-cellule"><p class="petit"><strong>La communauté :</strong> ' + esc(p.communaute.nom) + (p.communaute.taille ? ' (' + esc(p.communaute.taille) + ')' : '') + '</p>' + (p.communaute.manque ? '<p class="petit"><strong>Ce qui lui manque :</strong> ' + esc(p.communaute.manque) + '</p>' : '') + ((p.communaute.lieux || []).length ? '<p class="petit doux">Où elle se retrouve : ' + p.communaute.lieux.map(esc).join(' ; ') + '</p>' : '') + '</div>' : '') +
      (p.concept ? '<div class="pr-cellule"><p class="petit"><strong>L\'idée qui crée la demande :</strong> ' + esc(p.concept.idee) + '</p>' + (p.concept.serie ? '<p class="petit"><strong>La série :</strong> ' + esc(p.concept.serie) + '</p>' : '') + (p.concept.coup ? '<p class="petit"><strong>Le coup :</strong> ' + esc(p.concept.coup) + '</p>' : '') + '</div>' : '') +
      '<div class="pr-chiffres"><div><span>Prix conseillé</span><strong class="mono">' + eur(u.prix) + '</strong></div><div><span>Coût rendu' + (p.prix_verifie ? ' (CJ)' : '') + '</span><strong class="mono">' + eur(u.cout_rendu.total) + '</strong></div><div><span>Marge</span><strong class="mono">' + eur(u.marge) + '</strong></div><div><span>ROAS seuil</span><strong class="mono">' + (u.roas_seuil ? String(u.roas_seuil).replace('.', ',') : 'perte') + '</strong></div></div>' +
      '<p class="petit"><span class="pill ' + V + '">' + esc({ rentable: 'rentable', serre: 'serré', difficile: 'difficile', perte: 'perte' }[p.economie.verdict] || '') + '</span> Avec une pub moyenne (' + eur(sc[1].cpa) + ' par vente), il reste ' + eur(sc[1].benefice_vente) + ' par vente' + (p.economie.prix_rentable_moyen && p.economie.prix_rentable_moyen > u.prix ? ' ; rentable dès ' + eur(p.economie.prix_rentable_moyen) : '') + '.</p>' +
      blocPouls(p) +
      '<details><summary class="petit">Le détail : score, stratégie, site, pubs, preuves</summary><div class="score-detail">' + Object.keys(p.score.detail).map((c) => '<span>' + esc(SCORE_NOMS[c] || c) + ' <b>' + p.score.detail[c] + '/5</b> <small>×' + p.score.poids[c] + ' %' + (MESURABLES[c] ? (p.mesure && p.mesure.notes && p.mesure.notes[MESURABLES[c]] != null ? ' · mesuré' : ' · estimé') : '') + '</small></span>').join('') + '</div>' +
      (p.angle ? '<p class="petit"><strong>Angle :</strong> ' + esc(p.angle) + '</p>' : '') + (p.strategie ? '<p class="petit"><strong>Stratégie :</strong> ' + esc(p.strategie) + '</p>' : '') +
      ((p.structure_site || []).length ? '<p class="petit"><strong>Le site :</strong> ' + p.structure_site.map(esc).join(' → ') + '</p>' : '') + ((p.idees_pub || []).length ? '<p class="petit"><strong>Pubs :</strong> ' + p.idees_pub.map(esc).join(' ; ') + '</p>' : '') +
      ((p.preuves || []).length ? '<p class="petit"><strong>Preuves :</strong> ' + p.preuves.map(esc).join(' ; ') + '</p>' : '') + ((p.risques || []).length ? '<p class="petit"><strong>Risques :</strong> ' + p.risques.map(esc).join(' ; ') + '</p>' : '') +
      ((p.sources || []).length ? '<p class="petit">' + p.sources.map((s) => '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.titre || 'source') + '</a>').join(' · ') + '</p>' : '') + '</details>' +
      (p.boutique ? '<a class="btn" href="#/b/' + p.boutique + '">Voir la boutique</a>' : '<span class="video-actions"><button type="button" class="btn noir" data-action="radar-lancer" data-idee="' + i.id + '" data-index="' + k + '">Lancer la boutique</button>' +
        (!p.prix_verifie ? '<button type="button" class="btn fantome" data-action="radar-cj" data-idee="' + i.id + '" data-index="' + k + '">Le faire chercher par CJ</button>' : '') + '</span>') + '</article>';
  }
  function rendreIdees() {
    const z = $('#idees');
    if (!z) return;
    const l = S.radar || [];
    if (!l.length) { z.innerHTML = '<div class="vide"><p>Lance une première recherche : la cellule choisie revient avec huit à dix produits chiffrés.</p></div>'; return; }
    z.innerHTML = l.map((i) => {
      const d = i.demande || {}, r = i.resultat || {};
      const cel = RADAR_CELLULES.find((x) => x[0] === (d.cellule || 'demande')) || RADAR_CELLULES[0];
      const tete = '<div class="idee-tete"><div><strong>' + esc(d.theme || 'Recherche libre') + '</strong><span class="doux petit"> · ' + esc(cel[2] + ', ' + cel[1].toLowerCase()) + ' · ' + esc(quand(i.created_at)) + (d.prix_min || d.prix_max ? ' · ' + (d.prix_min || 0) + ' à ' + (d.prix_max || '…') + ' €' : '') + (i.cout_usd ? ' · IA ' + usd(i.cout_usd) : '') + '</span></div><button type="button" class="mini" data-action="radar-supprimer" data-idee="' + i.id + '">Retirer</button></div>';
      if (i.statut === 'attente' || i.statut === 'en_cours') return '<section class="idee carte-blanche">' + tete + '<div class="vide"><span class="pulse" aria-hidden="true"></span><p>' + ({ demande: 'Inès cherche : tendances, preuves de traction, fournisseurs.', niches: 'Jade lit les communautés : forums, groupes, avis, ce qui leur manque.', creer: 'Oscar cherche les produits dont une idée peut créer l\'envie.' }[d.cellule || 'demande']) + ' Une à deux minutes.</p></div></section>';
      if (i.statut === 'erreur') return '<section class="idee carte-blanche">' + tete + '<div class="bandeau rouge"><p>' + esc(i.erreur || 'Erreur') + '</p><button type="button" class="btn" data-action="radar-relancer" data-idee="' + i.id + '">Relancer</button></div></section>';
      const po = r.pouls || {};
      const pouls = po.branche ? '<p class="petit doux">Le pouls : ' + (po.mesures || 0) + ' produit' + ((po.mesures || 0) > 1 ? 's' : '') + ' mesuré' + ((po.mesures || 0) > 1 ? 's' : '') + ', ' + (po.credits || 0) + ' crédits ScrapeCreators (environ ' + usd(po.cout_usd || 0) + ')' + (po.restants != null ? ', il en reste ' + nb(po.restants) : '') + '.' + (po.erreur ? ' <span class="rouge-texte">' + esc(po.erreur) + '</span>' : '') + '</p>' +
        ((po.veille || []).length ? '<details><summary class="petit">Ce qui circulait sur TikTok au moment de la recherche</summary><ul class="petit liens-pouls">' + po.veille.map((v) => '<li><a href="' + esc(v.url) + '" target="_blank" rel="noopener noreferrer">' + esc(v.texte || 'vidéo') + '</a> <span class="doux">' + nb(v.vues) + ' vues, ' + esc(datePouls(v.le)) + '</span></li>').join('') + '</ul></details>' : '') : '';
      return '<section class="idee carte-blanche">' + tete + ((r.tendances || []).length ? '<p class="petit doux">Tendances : ' + r.tendances.map(esc).join(' · ') + '</p>' : '') + pouls + '<div class="produits-radar">' + (r.produits || []).map((p, k) => carteProduit(i, p, k)).join('') + '</div></section>';
    }).join('');
  }
  async function pomperRadar() {
    if (S.radarPompe) return;
    const i = (S.radar || []).find((x) => x.statut === 'attente' || x.statut === 'en_cours');
    if (!i || S.vue !== 'radar') return;
    S.radarPompe = true;
    try {
      const r = await agir('radar_avancer', { idee: i.id });
      const k = S.radar.findIndex((x) => x.id === i.id); if (k >= 0) S.radar[k] = r.idee;
      rendreIdees();
      if (!r.avance) await attendre(8000);
    } catch (x) { await attendre(12000); }
    S.radarPompe = false;
    if (S.vue === 'radar' && (S.radar || []).some((x) => x.statut === 'attente' || x.statut === 'en_cours')) pomperRadar();
  }
  async function lancerRadar(f) {
    const b = $('button[type="submit"]', f); b.disabled = true;
    try {
      const ce = f.querySelector('input[name="cellule"]:checked');
      const r = await agir('radar', { theme: f.theme.value.trim(), prix_min: f.prix_min.value, prix_max: f.prix_max.value, budget: f.budget.value, exclure: f.exclure.value.trim(), cellule: ce ? ce.value : 'demande' });
      S.radar = [r.idee].concat(S.radar || []); rendreIdees(); f.reset(); pomperRadar();
    } catch (x) { toast(x.message, 'ko'); }
    b.disabled = false;
  }
  async function actionRadar(act, a) {
    const id = Number(a.dataset.idee);
    try {
      if (act === 'radar-supprimer') { if (!(await confirmer('Retirer cette recherche ?', 'Les boutiques déjà lancées restent.', 'Retirer', true))) return; await agir('radar_supprimer', { idee: id }); S.radar = S.radar.filter((x) => x.id !== id); rendreIdees(); return; }
      if (act === 'radar-relancer') { const r = await agir('radar_relancer', { idee: id }); const k = S.radar.findIndex((x) => x.id === id); if (k >= 0) S.radar[k] = r.idee; rendreIdees(); return; }
      if (act === 'radar-cj') {
        // (le produit d'Inès que CJ n'a pas encore : le formulaire du catalogue, déjà rempli)
        const idee = S.radar.find((x) => x.id === id), pr = idee && ((idee.resultat || {}).produits || [])[Number(a.dataset.index)];
        if (!pr) return;
        filtresCat();
        S.cat.pre = { nom: pr.mots_cles_en || pr.nom, lien: pr.lien_fournisseur || '', remarque: String(pr.nom + (pr.niche ? ' (' + pr.niche + ')' : '')).slice(0, 200), origine: { idee: id, produit: Number(a.dataset.index) } };
        location.hash = '#/catalogue';
        setTimeout(() => { const z = $('#cat-cj'); if (z) z.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 600);
        return;
      }
      if (act === 'radar-lancer') {
        a.disabled = true;
        const r = await agir('radar_lancer', { idee: id, index: Number(a.dataset.index) });
        await charger(); majCoquille(); toast('Boutique lancée : l\'équipe s\'y met', 'ok');
        location.hash = '#/b/' + r.boutique.id;
      }
    } catch (x) { a.disabled = false; toast(x.message, 'ko'); }
  }

  /* ── les gestes de la nouvelle organisation : le menu, le thème, l'accueil, le catalogue ── */
  async function apresCle() { await charger(); majCoquille(); if (S.vue === 'accueil') { S.tbEtape = null; await chargerTableau(); } else if (S.vue === 'catalogue') { S.cat.d = null; rendreVue(); } else if (S.vue === 'reglages') rendreVue(); }
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    const t = f.dataset.form;
    if (t === 'tb-cle-claude' || t === 'tb-cle-cj') {
      e.preventDefault();
      const b = $('button[type="submit"]', f);
      b.disabled = true;
      try {
        const r = await agir(t === 'tb-cle-claude' ? 'cle_claude' : 'cle_cj', { cle: f.cle.value });
        toast(t === 'tb-cle-claude' ? (r.avertissement ? 'Clé Claude branchée : ' + r.avertissement : 'Clé Claude branchée : l\'équipe peut travailler') : 'Fournisseur branché : le catalogue est ouvert', 'ok');
        await apresCle();
      } catch (x) { toast(x.message, 'ko'); if (b.isConnected) b.disabled = false; }
      return;
    }
    if (t === 'cj-chercher') {
      e.preventDefault();
      const b = $('button[type="submit"]', f);
      if (f.nom.value.trim().length < 3) { toast('Donne le nom du produit', 'ko'); f.nom.focus(); return; }
      b.disabled = true; b.textContent = 'Envoi à CJ…';
      try {
        const r = await agir('recherche_cj', { nom: f.nom.value.trim(), lien: f.lien.value.trim(), image: f.image.value.trim(), prix_usd: f.prix_usd.value, remarque: f.remarque.value.trim(), similaire: f.similaire.checked, origine: (S.cat.pre || {}).origine || null });
        S.cat.pre = null;
        if (S.cat.d) S.cat.d.recherches = r.recherches;
        rendreCatalogue();
        toast('CJ cherche ce produit : réponse en général sous 24 heures', 'ok');
      } catch (x) { toast(x.message, 'ko'); if (b.isConnected) { b.disabled = false; b.textContent = 'Le faire chercher par CJ'; } }
      return;
    }
    if (t === 'cat-recherche') { e.preventDefault(); filtresCat().q = f.q.value.trim(); if (S.cat.f.vue === 'selection') S.cat.f.vue = ''; chargerCatalogue(); return; }
    if (t === 'cat-lancer') {
      e.preventDefault();
      const fi = S.cat && S.cat.fiche, b = $('button[type="submit"]', f), modale = f.closest('.modale');
      if (!fi) return;
      b.disabled = true; b.textContent = 'L\'équipe se met en place…';
      try {
        const r = await agir('catalogue_lancer', { pid: fi.pid, gamme: (f.gamme.value || fi.gamme), prix: f.prix.value, notes: f.notes.value.trim(), depuis: (fi.livraisons[0] || {}).depuis || null });
        if (modale && modale._fin) modale._fin();
        fermerFiche();
        await charger(); majCoquille(); S.tb = null;
        toast('Site lancé : l\'équipe part de la fiche du fournisseur', 'ok');
        location.hash = '#/b/' + r.boutique.id;
      } catch (x) { toast(x.message, 'ko'); if (b.isConnected) { b.disabled = false; b.textContent = 'Lancer l\'équipe'; } }
    }
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-action]');
    if (!a) return;
    const act = a.dataset.action;
    if (act === 'theme') return changerTheme();
    if (act === 'menu') { const c = $('.coque'); if (c) c.classList.toggle('menu-ouvert'); return; }
    if (act === 'menu-fermer') return fermerMenu();
    if (act === 'tb-etape') { S.tbEtape = a.dataset.id; rendreTableau(); const pn = $('.dm-panneau'); if (pn && matchMedia('(max-width: 860px)').matches) pn.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    if (act === 'tb-recharger') return chargerTableau();
    if (act === 'tb-mesure') { S.tbMesure = a.dataset.mesure; const c = a.closest('.courbe'); if (c) { c.outerHTML = blocCourbe(); dessinerCourbe(true); } return; }
    if (act === 'tb-aller-demarrage') { const dm = $('#demarrage'); if (dm) { dm.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); const champ = $('.dm-panneau input, .dm-panneau a.btn, .dm-panneau button', dm); if (champ) setTimeout(() => champ.focus({ preventScroll: true }), 350); } return; }
    if (!/^cat-/.test(act)) return;
    const f = filtresCat();
    if (act === 'cat-univers') { f.univers = a.dataset.cle || ''; f.rayon = ''; return chargerCatalogue(); }
    if (act === 'cat-vue') { f.vue = a.dataset.vue || ''; return chargerCatalogue(); }
    if (act === 'cat-gamme') { f.gamme = a.dataset.gamme || ''; return chargerCatalogue(); }
    if (act === 'cat-page') { f.page = Math.max(1, Number(a.dataset.page) || 1); await chargerCatalogue(true); const z = $('#cat'); if (z) z.scrollIntoView({ block: 'start' }); return; }
    if (act === 'cat-vider') { Object.assign(f, { q: '', univers: '', gamme: '', rayon: '', pays: '', vue: '', tri: '', ce: false }); return chargerCatalogue(); }
    if (act === 'cat-recharger') return chargerCatalogue(true);
    if (act === 'cat-fiche') return ouvrirFiche(a.dataset.pid);
    if (act === 'cat-fermer') return fermerFiche();
    if (act === 'cat-garder') return garderProduit(a.dataset.pid, a);
    if (act === 'cat-lancer') return ouvrirLancement();
    if (act === 'cat-photo') {
      const k = Number(a.dataset.k) || 0, fi = S.cat.fiche, g = $('.fiche-grande img');
      if (!fi || !g) return;
      S.cat.ficheVue = k; g.src = fi.images[k];
      $$('.fiche-vignettes button').forEach((b, i) => b.classList.toggle('active', i === k));
    }
  });
  document.addEventListener('change', async (e) => {
    const c = e.target.closest('[data-cat]');
    if (!c) return;
    const f = filtresCat(), k = c.dataset.cat;
    if (k === 'fr') {
      c.disabled = true;
      try { await agir('catalogue_fr', { oui: c.checked }); if (S.cat.d) S.cat.d.traduction = c.checked; toast(c.checked ? 'Noms en français allumés : Claude traduit chaque page' : 'Noms en français éteints', 'ok'); await chargerCatalogue(true); }
      catch (x) { toast(x.message, 'ko'); c.checked = !c.checked; }
      if (c.isConnected) c.disabled = false;
      return;
    }
    if (k === 'ce') f.ce = c.checked; else f[k] = c.value;
    chargerCatalogue();
  });
  // les filtres rangés du téléphone : ouverts une fois, ils le restent quand la liste se recharge
  document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.classList && d.classList.contains('cat-plus') && S.cat && etroit()) S.cat.filtresOuverts = d.open; }, true);
  // une photo du fournisseur qui ne charge pas : la carte reste, sans image cassée
  document.addEventListener('error', (e) => {
    const t = e.target;
    if (!t || t.tagName !== 'IMG') return;
    const cadre = t.closest('.prod-image, .fiche-grande, .fiche-vignettes button, .variante, .site-couverture');
    if (cadre) { cadre.classList.add('sans-image'); t.remove(); }
  }, true);
  document.addEventListener('pointermove', (e) => { if (S.vue === 'accueil') survolCourbe(e); });
  document.addEventListener('pointerleave', () => survolCourbe(null));
  let redimCourbe = null;
  window.addEventListener('resize', () => { if (S.vue !== 'accueil' || !S.tb) return; clearTimeout(redimCourbe); redimCourbe = setTimeout(() => dessinerCourbe(false), 120); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (S.cat && S.cat.fiche && !$('.modale')) fermerFiche(); fermerMenu(); return; }
    if (e.key === '/' && S.vue === 'catalogue' && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target.tagName || ''))) { const q = $('#cat-q'); if (q && !q.disabled) { e.preventDefault(); q.focus(); } }
  });
  // l'accueil reste à jour tant qu'il est ouvert (la chaîne passe toutes les cinq minutes)
  setInterval(() => { if (!document.hidden && S.etat && S.etat.ouvert && S.vue === 'accueil' && !$('.dm-panneau input:focus')) chargerTableau(); }, 120000);

  demarrer();
})();
