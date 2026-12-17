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
    etat: null, d: null, vue: 'boutiques', sel: null, b: null, onglet: 'textes', sale: false,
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
  function confirmer(titre, texte, bouton, danger) {
    return new Promise((ok) => {
      const m = document.createElement('div');
      m.className = 'modale';
      m.innerHTML = '<div class="modale-carte" role="dialog" aria-modal="true"><h3>' + esc(titre) + '</h3><p>' + esc(texte) + '</p><div class="modale-actions"><button class="btn" data-r="non">Annuler</button><button class="btn ' + (danger ? 'rouge' : 'noir') + '" data-r="oui">' + esc(bouton) + '</button></div></div>';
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
    rendre();
  }
  async function charger() { S.d = await lire('accueil'); }
  function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const m = h.match(/^b\/(\d+)/);
    if (m) { S.vue = 'boutiques'; choisir(Number(m[1])); }
    else if (h === 'nouvelle') { S.vue = 'boutiques'; choisir('nouvelle'); }
    else if (h === 'commandes' || h === 'messages' || h === 'reglages') { S.vue = h; arreterPompe(); rendreVue(); }
    else { S.vue = 'boutiques'; const enCours = S.d && S.d.boutiques[0]; choisir(enCours ? enCours.id : 'nouvelle', true); }
    $$('.nav a').forEach((a) => a.classList.toggle('actif', a.dataset.vue === S.vue));
  }
  window.addEventListener('hashchange', () => { if (S.etat && S.etat.ouvert) route(); });

  function rendre() {
    const app = $('#app');
    if (!S.etat || !S.etat.connecte) { app.innerHTML = vueConnexion(); return; }
    if (!S.etat.ouvert) { app.innerHTML = '<div class="plein-centre"><div class="carte-seule"><div class="logo">Comptoir</div><p>Le Comptoir n\'est pas ouvert sur ce compte. Demande à Louis.</p><button class="btn" data-action="deconnexion">Changer de compte</button></div></div>'; return; }
    app.innerHTML = coquille() + '<main id="vue"></main>';
    route();
  }

  /* ── la porte ── */
  function vueConnexion() {
    return '<div class="plein-centre"><form class="carte-seule" data-form="connexion" novalidate><div class="logo">Comptoir</div>' +
      '<p class="doux">La machine à boutiques de la tour. Connecte-toi avec ton compte du studio.</p>' +
      '<label class="champ"><span>Identifiant</span><input name="identifiant" autocomplete="username" required></label>' +
      '<label class="champ"><span>Mot de passe</span><input name="mdp" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn noir grand" type="submit">Entrer</button><p class="erreur" hidden></p></form></div>';
  }

  /* ── la barre du haut ── */
  function coquille() {
    const d = S.d, c = d.chiffres;
    const manque = d.vendeur_manque.length || !d.stripe.branche;
    return '<header class="barre"><a class="logo" href="#/" aria-label="Comptoir, accueil"><span class="logo-signe" aria-hidden="true"></span>Comptoir</a>' +
      '<nav class="nav" aria-label="Sections"><a href="#/" data-vue="boutiques">Boutiques</a>' +
      '<a href="#/commandes" data-vue="commandes">Commandes' + (c.a_preparer ? ' <span class="compte">' + c.a_preparer + '</span>' : '') + '</a>' +
      '<a href="#/messages" data-vue="messages">Messages' + (c.messages ? ' <span class="compte">' + c.messages + '</span>' : '') + '</a>' +
      '<a href="#/reglages" data-vue="reglages">Réglages' + (manque ? ' <span class="point" title="À compléter"></span>' : '') + '</a></nav>' +
      '<div class="kpis"><div class="kpi"><span>Ventes 30 j</span><strong>' + eur(c.ventes_30j) + '</strong></div><div class="kpi"><span>Commandes 30 j</span><strong>' + c.commandes_30j + '</strong></div></div>' +
      '<a class="btn noir" href="#/nouvelle"><span aria-hidden="true">+</span> Nouvelle boutique</a>' +
      '<button class="btn fantome icone" data-action="deconnexion" title="Se déconnecter" aria-label="Se déconnecter"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/></svg></button></header>';
  }
  function majCoquille() { const h = $('.barre'); if (h && S.d) { const n = document.createElement('div'); n.innerHTML = coquille(); h.replaceWith(n.firstChild); $$('.nav a').forEach((a) => a.classList.toggle('actif', a.dataset.vue === S.vue)); } }

  function rendreVue() {
    const v = $('#vue');
    if (!v) return;
    if (S.vue === 'commandes') { v.innerHTML = '<div class="page"><div class="page-tete"><h1>Commandes</h1><p class="doux">Les paiements reçus sur toutes les boutiques. Marque l\'expédition avec le suivi : le client reçoit l\'email.</p></div><div id="commandes" class="carte-blanche"><div class="chargement">Chargement…</div></div></div><aside id="tiroir" class="tiroir" hidden></aside>'; chargerCommandes(); return; }
    if (S.vue === 'messages') { v.innerHTML = '<div class="page"><div class="page-tete"><h1>Messages</h1><p class="doux">Ce que les clients écrivent depuis la page Contact des boutiques. Réponds depuis ta boîte mail : le bouton prépare la réponse.</p></div><div id="messages" class="carte-blanche"><div class="chargement">Chargement…</div></div></div>'; chargerMessages(); return; }
    if (S.vue === 'reglages') { v.innerHTML = vueReglages(); return; }
    v.innerHTML = '<div class="atelier"><aside class="liste" id="liste" aria-label="Tes boutiques"></aside><section class="detail" id="detail"></section></div>';
    majListe();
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
          '<span class="carte-infos"><strong>' + esc(b.nom || 'Nouvelle boutique') + '</strong><span class="doux ellipse">' + esc(b.produit_nom || 'L\'équipe lit le produit…') + '</span>' +
          '<span class="carte-pied"><span class="pill ' + (STATUT_CLASSE[b.statut] || '') + '">' + esc(b.statut_nom) + '</span>' + (b.prix ? '<span class="mono">' + eur(b.prix) + '</span>' : '') + (b.statut === 'en_ligne' ? '<span class="pill ' + (b.ventes ? 'vert-plein' : 'contour') + '">' + (b.ventes ? 'Ventes ouvertes' : 'Ventes fermées') + '</span>' : '') + '</span></span>' + prog + '</a>';
      }).join('') : '<p class="vide-liste doux">Aucune boutique pour l\'instant. La première se lance à droite.</p>');
  }

  async function choisir(id, remplace) {
    if (remplace && id !== 'nouvelle' && location.hash !== '#/b/' + id) { history.replaceState(null, '', '#/b/' + id); }
    const change = S.sel !== id;
    S.sel = id;
    if (!$('#detail') || !$('#liste')) rendreVue();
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
      '<p class="note doux">Le coût de chaque étape s\'affiche (sur ta clé Claude, dans ton budget du jour : ' + usd(m.budget_jour) + '). La boutique se publie à la fin, ventes fermées : tu ouvres le paiement quand tout te va.</p></form></div>' +
      '<aside class="equipe-carte"><h3>L\'équipe</h3><ol class="equipe-liste">' + S.d.etapes.map((e) => {
        const a = S.d.equipe[e.agent];
        return '<li class="' + (e.bientot ? 'bientot' : '') + '"><span class="avatar" style="--c:' + esc(a.couleur) + '">' + esc(a.prenom[0]) + '</span><span><strong>' + esc(a.prenom) + '</strong> <span class="doux">' + esc(a.metier) + '</span><br><span class="petit">' + esc(e.fait) + '</span></span>' + (e.bientot ? '<span class="pill contour">Mission suivante</span>' : '') + '</li>';
      }).join('') + '</ol></aside></div>';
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
    const avant = S.b;
    S.b = b;
    // la ligne de la liste suit
    const i = S.d.boutiques.findIndex((x) => x.id === b.id);
    const resume = { id: b.id, slug: b.slug, nom: b.nom, statut: b.statut, statut_nom: b.statut_nom, produit_nom: b.produit_nom, prix: b.prix, avancement: b.avancement, couleurs: b.couleurs, ventes: b.ventes, image_url: b.image ? (b.liens || {})[b.image] : null, url: b.url };
    if (i >= 0) S.d.boutiques[i] = Object.assign({}, S.d.boutiques[i], resume); else S.d.boutiques.unshift(resume);
    majListe();
    if (force || !avant || avant.id !== b.id) { majDetail(); return; }
    majTete(); majChaine(); majBandeau(); majAlertes();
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
      (b.url ? ' · <a href="' + esc(b.url) + '" target="_blank" rel="noopener">' + esc(b.url.replace(/^https:\/\//, '')) + '</a>' : '') + '</p></div>' +
      '<div class="tete-actions">' +
      (b.statut === 'en_ligne' ? '<label class="interrupteur" title="' + (b.ventes ? 'Fermer les ventes' : 'Ouvrir les ventes : le bouton Ajouter au panier ouvre le paiement') + '"><input type="checkbox" data-action="ventes"' + (b.ventes ? ' checked' : '') + '><span class="glissiere" aria-hidden="true"></span><span>' + (b.ventes ? 'Ventes ouvertes' : 'Ventes fermées') + '</span></label>' : '') +
      (b.url && b.en_ligne ? '<a class="btn" href="' + esc(b.url) + '" target="_blank" rel="noopener">Voir en ligne <span aria-hidden="true">↗</span></a>' : '') +
      (enLigne ? '<button class="btn fantome" data-action="pause">' + (b.statut === 'pause' ? 'Reprendre' : 'Mettre en pause') + '</button>' : '') +
      (b.statut === 'prete' ? '<button class="btn noir" data-action="publier">Mettre en ligne</button>' : '') +
      '<button class="btn fantome" data-action="archiver">Archiver</button></div>';
  }

  /* ── la chaîne : l'équipe au travail ── */
  const ETAT_NOM = { attente: 'En attente', en_cours: 'En cours', fait: 'Fait', erreur: 'Arrêtée', bloque: 'Bloquée', bientot: 'Mission suivante' };
  function majChaine() {
    const b = S.b, z = $('#b-chaine');
    if (!z) return;
    const actuelle = b.statut === 'fabrication' ? b.etape : null;
    z.innerHTML = '<ol class="chaine">' + b.chaine.map((e, k) => {
      const a = S.d.equipe[e.agent];
      const courante = e.id === actuelle || (e.id === 'mise_en_ligne' && e.etat === 'en_cours');
      const etat = e.etat === 'attente' && courante && (S.pompe || b.statut === 'fabrication') ? 'attente' : e.etat;
      const refaire = e.etat === 'fait' && !e.bientot && b.statut !== 'fabrication' && e.id !== 'mise_en_ligne';
      return '<li class="etape ' + esc(etat) + (courante ? ' courante' : '') + '" style="--c:' + esc(a.couleur) + '">' +
        '<span class="avatar" aria-hidden="true">' + (e.etat === 'fait' ? '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>' : esc(a.prenom[0])) + '</span>' +
        '<span class="etape-texte"><span class="etape-nom">' + (k + 1) + '. ' + esc(e.nom) + '</span><span class="etape-agent">' + esc(a.prenom) + ' · ' + esc(e.etat === 'attente' && courante ? 'Au travail' : ETAT_NOM[e.etat] || e.etat) + (e.cout ? ' · ' + usd(e.cout) : '') + '</span>' +
        (e.note ? '<span class="etape-note" title="' + esc(e.note) + '">' + esc(e.note) + '</span>' : (e.bientot ? '<span class="etape-note">' + esc(e.fait) + '</span>' : '')) + '</span>' +
        (refaire ? '<button class="mini" data-action="refaire" data-etape="' + esc(e.id) + '" title="Refaire cette étape et les suivantes">Refaire</button>' : '') + '</li>';
    }).join('') + '</ol>';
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
    const enAttente = b.statut === 'fabrication' && b.chaine.find((x) => x.id === b.etape && x.etat === 'attente' && x.erreur);
    if (enAttente) { z.innerHTML = '<div class="bandeau jaune"><p>' + esc(enAttente.erreur) + '</p></div>'; return; }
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
    return b.statut === 'fabrication' || !!(ml && ml.etat === 'en_cours') || !!(b.publication && b.publication.en_cours);
  }
  function demarrerSuivi() {
    const b = S.b;
    if (!aSuivre(b)) return;
    if (!S.veille) S.veille = setInterval(rafraichir, 5000);
    if (b.statut === 'fabrication') pomper(b.id);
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
      if (!b || b.id !== id || b.statut !== 'fabrication') break;
      const x = b.chaine.find((e) => e.id === b.etape) || {};
      if (x.etat === 'erreur' || x.etat === 'bloque') break;
      try {
        const r = await agir('avancer', { id });
        if (!p.actif || S.pompe !== p) break;
        appliquer(r.boutique);
        if (!r.avance) await attendre(6000);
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
    const sel = $('[data-page]'); if (sel) sel.value = S.apercu.page;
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
  const ONGLETS = [['textes', 'Textes'], ['produit', 'Offre'], ['design', 'Design'], ['photos', 'Photos'], ['reglages', 'Vente'], ['commandes', 'Commandes']];
  function majOnglets() {
    const z = $('.onglets');
    if (!z) return;
    z.innerHTML = ONGLETS.map(([id, nom]) => '<button type="button" role="tab" data-onglet="' + id + '" aria-selected="' + (S.onglet === id) + '">' + nom + (id === 'commandes' && S.b.commandes ? ' <span class="compte">' + S.b.commandes + '</span>' : '') + '</button>').join('');
  }
  function majPanneau() {
    const z = $('#panneau'), b = S.b;
    if (!z || !b) return;
    S.sale = false;
    const pret = b.contenu && b.contenu.titre_produit;
    if (S.onglet === 'textes') z.innerHTML = pret ? panneauTextes(b) : attenteEquipe('Basile écrit les textes après la marque et le prix.');
    else if (S.onglet === 'produit') z.innerHTML = b.offre && b.offre.prix ? panneauProduit(b) : attenteEquipe('Nils lit le produit, puis Ava fixe l\'offre.');
    else if (S.onglet === 'design') z.innerHTML = b.da && b.da.direction ? panneauDesign(b) : attenteEquipe('Léna choisit la marque et le design après l\'offre.');
    else if (S.onglet === 'photos') z.innerHTML = panneauPhotos(b);
    else if (S.onglet === 'reglages') z.innerHTML = panneauVente(b);
    else if (S.onglet === 'commandes') { z.innerHTML = '<div class="chargement">Chargement…</div>'; lire('commandes', { id: b.id }).then((r) => { if (S.onglet === 'commandes' && S.b && S.b.id === b.id) z.innerHTML = tableCommandes(r.commandes, true); }).catch((e) => { z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }); }
    if (S.onglet === 'design') chargerPolices();
    majAlertes();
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
    const cout = Number((b.produit || {}).cout_estime_eur) || 0, d = douane(b);
    const stripe = arrondi(prix * 0.015 + 0.25);
    const liv = b.offre.livraison || {};
    return { cout, douane: d, stripe, reste: arrondi(prix - cout - d - stripe), port: liv.gratuite ? 0 : Number(liv.prix) || 0 };
  }
  function panneauProduit(b) {
    const f = b.produit || {}, o = b.offre || {}, l = o.livraison || {};
    const m = calculMarge(b, o.prix);
    const lots = (o.lots && o.lots.length ? o.lots : [{ quantite: 1, remise_pct: 0 }]).concat([{ quantite: '', remise_pct: '' }]).slice(0, 3);
    return '<form data-form="produit" class="formulaire">' +
      '<div class="fiche"><div class="fiche-ligne"><span class="doux">Produit</span><strong>' + esc(f.nom_generique || '') + '</strong></div>' +
      (f.categorie ? '<div class="fiche-ligne"><span class="doux">Catégorie</span><span>' + esc(f.categorie) + '</span></div>' : '') +
      '<div class="fiche-ligne"><span class="doux">Coût d\'achat estimé</span><span class="mono">' + (f.cout_estime_eur ? eur(f.cout_estime_eur) : 'inconnu') + '</span></div>' +
      '<div class="fiche-ligne"><span class="doux">Expédié depuis</span><span>' + esc(({ chine: 'Chine', ue: 'Union européenne', france: 'France' })[(f.livraison || {}).depuis] || 'inconnu') + '</span></div>' +
      (b.source.lien ? '<div class="fiche-ligne"><span class="doux">Source</span><a href="' + esc(b.source.lien) + '" target="_blank" rel="noopener noreferrer" class="ellipse">' + esc(b.source.lien.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60)) + '</a></div>' : '') +
      ((f.points_vigilance || []).length ? '<div class="fiche-bloc"><span class="doux">Points de vigilance (Nils)</span><ul>' + f.points_vigilance.slice(0, 5).map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' : '') + '</div>' +
      '<h3 class="titre-bloc">Prix</h3><div class="grille-2"><label class="champ"><span>Prix de vente (TTC)</span><div class="avec-unite"><input name="prix" type="number" step="0.1" min="1" max="5000" value="' + esc(o.prix) + '"><span>€</span></div></label>' +
      '<div class="marge" data-marge>' + vueMarge(m, o.prix) + '</div></div>' +
      (o.justification_prix ? '<p class="petit doux">Ava : ' + esc(o.justification_prix) + '</p>' : '') +
      '<h3 class="titre-bloc">Lots</h3><p class="petit doux">Des lots seulement si on en achète plusieurs (cadeau, famille, consommable). Le total est arrondi à ,90 et la remise affichée est la vraie.</p><div class="lots">' +
      lots.map((x, i) => '<div class="lot-ligne"><label><span class="sr">Quantité</span><input type="number" min="1" max="5" step="1" name="lot_q_' + i + '" value="' + esc(x.quantite) + '" placeholder="Qté"' + (i === 0 ? ' readonly' : '') + '></label><span class="doux">produits, remise</span><label><span class="sr">Remise</span><div class="avec-unite"><input type="number" min="0" max="35" step="1" name="lot_r_' + i + '" value="' + esc(x.remise_pct) + '" placeholder="0"' + (i === 0 ? ' readonly' : '') + '><span>%</span></div></label><span class="lot-total mono" data-lot-total="' + i + '"></span></div>').join('') + '</div>' +
      '<h3 class="titre-bloc">Livraison</h3><div class="grille-2"><label class="case"><input type="checkbox" name="gratuite"' + (l.gratuite ? ' checked' : '') + '> Livraison offerte</label><label class="champ" data-si-payante' + (l.gratuite ? ' hidden' : '') + '><span>Frais de port</span><div class="avec-unite"><input name="port" type="number" step="0.1" min="0" max="100" value="' + esc(l.prix || 0) + '"><span>€</span></div></label></div>' +
      '<div class="grille-2"><label class="champ"><span>Délai de transport, au plus tôt</span><div class="avec-unite"><input name="delai_min" type="number" min="1" max="30" value="' + esc(l.delai_min) + '"><span>jours ouvrés</span></div></label><label class="champ"><span>Au plus tard</span><div class="avec-unite"><input name="delai_max" type="number" min="1" max="45" value="' + esc(l.delai_max) + '"><span>jours ouvrés</span></div></label></div>' +
      '<p class="petit doux">S\'y ajoute la préparation (onglet Vente). Annonce un délai prudent : un colis en retard coûte plus cher qu\'un délai long.</p>' +
      ((o.idees_contenu || []).length ? '<h3 class="titre-bloc">Idées de vidéos (Ava)</h3><ol class="idees">' + o.idees_contenu.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ol><p class="petit doux">Kenza les tournera à la mission suivante. En attendant, tu peux les filmer toi-même.</p>' : '') +
      '</form>';
  }
  function vueMarge(m, prix) {
    return '<span class="doux petit">Reste par vente, avant la pub</span><strong class="mono ' + (m.reste < 8 ? 'rouge-texte' : '') + '">' + eur(m.reste) + '</strong><span class="petit doux">' + eur(prix) + ' − achat ' + eur(m.cout) + (m.douane ? ' − douane UE ' + eur(m.douane) : '') + ' − Stripe ' + eur(m.stripe) + (m.cout ? '' : ' (coût d\'achat inconnu)') + '</span>';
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
    return sauver({ offre: { prix: Number(f.prix.value), lots, livraison: { gratuite: f.gratuite.checked, prix: Number(f.port.value) || 0, delai_min: Number(f.delai_min.value), delai_max: Number(f.delai_max.value) } } }, 'Offre enregistrée');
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
    return sauver({ da: { direction: (f.querySelector('input[name="direction"]:checked') || {}).value, accent, hero: f.hero.value }, marque: { nom: f.marque_nom.value, slogan: f.slogan.value } }, 'Design enregistré');
  }

  // Photos : l'ordre, celles qu'on garde, leur rôle
  const ROLES = { produit: 'Produit', ambiance: 'Ambiance', detail: 'Détail', schema: 'Schéma', taille: 'Taille', ecarte: 'Écartée' };
  function panneauPhotos(b) {
    const imgs = (b.images || []).slice();
    return '<div class="formulaire"><div class="photos-tete"><p class="petit doux">La première photo gardée ouvre la galerie. Une photo avec du texte incrusté (souvent celles des fournisseurs) vend moins bien.</p><label class="btn"><input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-ajout-photos>Ajouter des photos</label></div>' +
      (imgs.length ? '<ol class="photos" data-form="photos">' + imgs.map((i, k) => '<li class="photo' + (i.garde ? '' : ' ecartee') + '" data-sha="' + esc(i.sha) + '"><span class="photo-img"><img src="' + esc((b.liens || {})[i.chemin] || '') + '" alt="" loading="lazy">' + (i.texte ? '<span class="pill jaune">Texte incrusté</span>' : '') + '</span>' +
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
  function panneauVente(b) {
    const r = b.reglages;
    return '<form data-form="vente" class="formulaire">' +
      '<h3 class="titre-bloc">Pays livrés</h3><div class="pays">' + Object.keys(S.d.pays).map((p) => '<label class="case"><input type="checkbox" name="pays" value="' + p + '"' + (r.pays.indexOf(p) >= 0 ? ' checked' : '') + '> ' + esc(S.d.pays[p]) + '</label>').join('') + '</div>' +
      '<p class="petit doux">Outre-mer : l\'octroi de mer et des délais plus longs s\'appliquent ; ne coche qu\'en connaissance de cause.</p>' +
      '<div class="grille-2"><label class="champ"><span>Retours acceptés pendant</span><div class="avec-unite"><input name="retours_jours" type="number" min="14" max="100" value="' + esc(r.retours_jours) + '"><span>jours</span></div><small>14 jours au minimum (droit de rétractation).</small></label>' +
      '<label class="champ"><span>Préparation avant expédition</span><div class="avec-unite"><input name="preparation_jours" type="number" min="0" max="10" value="' + esc(r.preparation_jours) + '"><span>jours ouvrés</span></div></label></div>' +
      '<label class="champ"><span>Email de contact affiché</span><input name="email" type="email" value="' + esc(r.email || '') + '" placeholder="' + esc((S.d.vendeur || {}).email || 'contact@…') + '"><small>Sinon, celui du vendeur (Réglages).</small></label>' +
      '<h3 class="titre-bloc">Médiateur de la consommation</h3><p class="petit doux">Obligatoire pour vendre aux particuliers. Adhésion annuelle auprès d\'un médiateur agréé (ex. CM2C, Medicys), puis son nom et son site ici : ils s\'affichent dans les CGV.</p>' +
      '<div class="grille-2"><label class="champ"><span>Nom du médiateur</span><input name="mediateur_nom" maxlength="120" value="' + esc((r.mediateur || {}).nom || '') + '"></label><label class="champ"><span>Son site</span><input name="mediateur_url" type="url" value="' + esc((r.mediateur || {}).url || '') + '" placeholder="https://…"></label></div></form>';
  }
  async function enregistrerVente() {
    const f = $('[data-form="vente"]');
    const pays = $$('input[name="pays"]:checked', f).map((x) => x.value);
    if (!pays.length) { toast('Coche au moins un pays.', 'ko'); return; }
    return sauver({ reglages: { pays, retours_jours: Number(f.retours_jours.value), preparation_jours: Number(f.preparation_jours.value), email: f.email.value.trim(), mediateur: { nom: f.mediateur_nom.value.trim(), url: f.mediateur_url.value.trim() } } }, 'Réglages enregistrés');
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
  const STATUT_CMD_CLASSE = { payee: 'bleu', preparation: 'jaune', expediee: 'vert', livree: 'vert-plein', remboursee: 'gris', annulee: 'gris' };
  function tableCommandes(liste, dansBoutique) {
    if (!liste.length) return '<div class="vide"><p>Pas encore de commande.' + (dansBoutique ? ' Elles arrivent ici dès que les ventes sont ouvertes.' : '') + '</p></div>';
    return '<div class="table-defile"><table class="table"><thead><tr><th>N°</th><th>Date</th>' + (dansBoutique ? '' : '<th>Boutique</th>') + '<th>Client</th><th class="droite">Montant</th><th>Statut</th></tr></thead><tbody>' +
      liste.map((c) => '<tr data-commande="' + c.id + '" tabindex="0"><td class="mono">' + esc(c.numero) + (c.test ? ' <span class="pill contour">test</span>' : '') + '</td><td>' + esc(quand(c.created_at)) + '</td>' + (dansBoutique ? '' : '<td>' + esc(c.boutique) + '</td>') + '<td>' + esc((c.client || {}).nom || '') + '<br><span class="doux petit">' + esc(((c.client || {}).adresse || {}).ville || '') + '</span></td><td class="droite mono">' + eur(c.montant) + '</td><td><span class="pill ' + (STATUT_CMD_CLASSE[c.statut] || '') + '">' + esc(S.d.statuts_commande[c.statut] || c.statut) + '</span></td></tr>').join('') + '</tbody></table></div>';
  }
  async function chargerCommandes() {
    try {
      const r = await lire('commandes'); S.commandes = r.commandes; const z = $('#commandes'); if (z) z.innerHTML = tableCommandes(r.commandes, false);
      if (S.cmdOuvrir) { ouvrirCommande(S.cmdOuvrir); S.cmdOuvrir = null; }
    }
    catch (e) { const z = $('#commandes'); if (z) z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }
  function ouvrirCommande(id) {
    const c = (S.commandes || []).find((x) => x.id === id);
    const t = $('#tiroir');
    if (!c || !t) return;
    const a = (c.client || {}).adresse || {}, sv = c.suivi || {};
    t.hidden = false;
    t.innerHTML = '<div class="tiroir-tete"><div><p class="surtitre">' + esc(c.boutique) + '</p><h2 class="mono">' + esc(c.numero) + '</h2></div><button class="btn fantome icone" data-action="fermer-tiroir" aria-label="Fermer">×</button></div>' +
      '<div class="tiroir-corps"><div class="fiche"><div class="fiche-ligne"><span class="doux">Payée le</span><span>' + esc(quand(c.created_at)) + (c.test ? ' (test)' : '') + '</span></div><div class="fiche-ligne"><span class="doux">Montant</span><strong class="mono">' + eur(c.montant) + '</strong></div><div class="fiche-ligne"><span class="doux">dont livraison</span><span class="mono">' + eur(c.livraison) + '</span></div></div>' +
      '<h3 class="titre-bloc">Articles</h3><ul class="articles">' + (c.lignes || []).map((l) => '<li><span>' + esc(l.produit) + (l.detail ? '<br><span class="doux petit">' + esc(l.detail) + '</span>' : '') + '</span><span class="mono">× ' + l.quantite + '</span><span class="mono">' + eur(l.total) + '</span></li>').join('') + '</ul>' +
      '<h3 class="titre-bloc">Livrer à</h3><p class="adresse">' + esc((c.client || {}).nom || '') + '<br>' + esc(a.ligne1 || '') + (a.ligne2 ? '<br>' + esc(a.ligne2) : '') + '<br>' + esc((a.cp || '') + ' ' + (a.ville || '')) + '<br>' + esc(a.pays || '') + '</p><p class="petit"><a href="mailto:' + esc((c.client || {}).email || '') + '">' + esc((c.client || {}).email || '') + '</a>' + ((c.client || {}).telephone ? ' · ' + esc(c.client.telephone) : '') + '</p>' +
      '<form data-form="commande" data-id="' + c.id + '" class="formulaire"><label class="champ"><span>Statut</span><select name="statut">' + Object.keys(S.d.statuts_commande).map((k) => '<option value="' + k + '"' + (c.statut === k ? ' selected' : '') + '>' + esc(S.d.statuts_commande[k]) + '</option>').join('') + '</select></label>' +
      '<div class="grille-2"><label class="champ"><span>Numéro de suivi</span><input name="numero" value="' + esc(sv.numero || '') + '"></label><label class="champ"><span>Transporteur</span><input name="transporteur" value="' + esc(sv.transporteur || '') + '" placeholder="La Poste, Colissimo, Cainiao…"></label></div>' +
      '<label class="champ"><span>Lien de suivi</span><input name="url" type="url" value="' + esc(sv.url || '') + '" placeholder="https://…"></label>' +
      '<label class="case"><input type="checkbox" name="prevenir" checked> Prévenir le client par email quand je passe en « Expédiée »</label>' +
      '<button class="btn noir grand" type="submit">Enregistrer</button></form>' +
      ((c.journal || []).length ? '<h3 class="titre-bloc">Journal</h3><ul class="journal">' + c.journal.slice(0, 12).map((j) => '<li><span class="doux petit">' + esc(quand(j.le)) + '</span> ' + esc(j.quoi) + '</li>').join('') + '</ul>' : '') + '</div>';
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
      charger().then(majCoquille).catch(() => null);
    } catch (e) { toast(e.message, 'ko'); }
  }

  /* ── les messages des clients ── */
  async function chargerMessages() {
    const z = $('#messages');
    try {
      const r = await lire('messages');
      S.messages = r.messages;
      if (!r.messages.length) { z.innerHTML = '<div class="vide"><p>Aucun message pour l\'instant.</p></div>'; return; }
      z.innerHTML = '<ul class="messages">' + r.messages.map((m) => '<li class="message-client ' + esc(m.statut) + '"><div class="message-tete"><strong>' + esc(m.nom || m.email) + '</strong><span class="doux petit">' + esc(m.boutique) + ' · ' + esc(quand(m.created_at)) + (m.commande ? ' · commande ' + esc(m.commande) : '') + '</span><span class="pill ' + (m.statut === 'nouveau' ? 'bleu' : 'gris') + '">' + esc({ nouveau: 'Nouveau', lu: 'Lu', repondu: 'Répondu', clos: 'Clos' }[m.statut] || m.statut) + '</span></div>' +
        (m.sujet ? '<p class="message-sujet">' + esc(m.sujet) + '</p>' : '') + '<p class="message-texte">' + esc(m.texte) + '</p>' +
        '<div class="message-actions"><a class="btn" href="mailto:' + esc(m.email) + '?subject=' + encodeURIComponent('Re: ' + (m.sujet || 'votre message') + (m.commande ? ' (' + m.commande + ')' : '')) + '" data-action="repondre" data-id="' + m.id + '">Répondre</a>' + (m.statut !== 'clos' ? '<button class="btn fantome" data-action="message-clos" data-id="' + m.id + '">Classer</button>' : '') + '</div></li>').join('') + '</ul>';
    } catch (e) { z.innerHTML = '<p class="doux">' + esc(e.message) + '</p>'; }
  }

  /* ── les réglages du compte : le vendeur, Stripe, l'équipe ── */
  function vueReglages() {
    const v = S.d.vendeur || {}, st = S.d.stripe, m = S.d.moi;
    const champ = (n, label, val, attrs) => '<label class="champ"><span>' + label + '</span><input name="' + n + '" value="' + esc(val || '') + '"' + (attrs || '') + '></label>';
    return '<div class="page reglages"><div class="page-tete"><h1>Réglages</h1><p class="doux">Ce qui vaut pour toutes tes boutiques.</p></div>' +
      '<section class="carte-blanche"><div class="section-tete"><h2>Le vendeur</h2><p class="doux">Il apparaît dans les mentions légales, les CGV et le formulaire de rétractation de chaque boutique.' + (v.source === 'tour' ? ' Repris de l\'identité de la tour : vérifie l\'adresse et le SIRET, puis enregistre.' : '') + '</p></div>' +
      (S.d.vendeur_manque.length ? '<div class="alerte jaune">Il manque ' + esc(S.d.vendeur_manque.join(', ')) + '.</div>' : '') +
      '<form data-form="vendeur" class="formulaire"><div class="grille-2">' + champ('prenom', 'Prénom', v.prenom, ' autocomplete="given-name"') + champ('nom', 'Nom', v.nom, ' autocomplete="family-name"') + '</div>' +
      '<div class="grille-2"><label class="champ"><span>Forme</span><select name="forme"><option value="Entreprise individuelle (micro-entreprise)"' + (!/soci|sas|sarl|eurl/i.test(v.forme || '') ? ' selected' : '') + '>Entreprise individuelle (micro)</option><option value="Société"' + (/soci|sas|sarl|eurl/i.test(v.forme || '') ? ' selected' : '') + '>Société</option></select></label>' + champ('entreprise', 'Nom commercial ou société', v.entreprise) + '</div>' +
      champ('adresse', 'Adresse', v.adresse, ' autocomplete="street-address"') + '<div class="grille-3">' + champ('cp', 'Code postal', v.cp, ' autocomplete="postal-code"') + champ('ville', 'Ville', v.ville, ' autocomplete="address-level2"') + champ('pays', 'Pays', v.pays || 'France') + '</div>' +
      '<div class="grille-3">' + champ('siret', 'SIRET', v.siret, ' inputmode="numeric" maxlength="17"') + champ('email', 'Email de contact', v.email, ' type="email"') + champ('telephone', 'Téléphone', v.telephone, ' type="tel"') + '</div>' +
      '<label class="champ"><span>TVA</span><select name="tva"><option value="franchise"' + (v.tva !== 'assujetti' ? ' selected' : '') + '>Franchise en base (TVA non applicable, art. 293 B du CGI)</option><option value="assujetti"' + (v.tva === 'assujetti' ? ' selected' : '') + '>Assujetti à la TVA (prix TTC)</option></select></label>' +
      '<button class="btn noir" type="submit">Enregistrer le vendeur</button></form></section>' +
      '<section class="carte-blanche"><div class="section-tete"><h2>Le paiement (Stripe)</h2><p class="doux">' + (st.branche ? 'Branché : ' + (st.source === 'tour' ? 'la clé Stripe de la tour' : 'ta clé') + ', mode ' + (st.mode === 'test' ? 'test' : 'réel') + ', se termine par ' + esc(st.fin) + '.' : 'Pas encore branché.') + '</p></div>' +
      '<p class="petit doux">Conseil : un compte Stripe à part pour tes boutiques (dans Stripe, « Nouveau compte », même entreprise) garde tes ventes e-commerce séparées de Studio Novalem. Colle sa clé secrète (sk_…) ou une clé limitée (rk_…, droit « Checkout Sessions : écriture »). Une clé de test (sk_test_…) permet d\'essayer un achat sans être débité.</p>' +
      '<form data-form="stripe" class="formulaire ligne-form"><label class="champ"><span class="sr">Clé Stripe</span><input name="cle" type="password" autocomplete="off" placeholder="sk_live_… ou rk_live_…"></label><button class="btn noir" type="submit">Brancher</button>' + (st.branche && st.source === 'compte' ? '<button class="btn fantome" type="button" data-action="stripe-retirer">Retirer ma clé</button>' : '') + '</form></section>' +
      '<section class="carte-blanche"><div class="section-tete"><h2>L\'équipe IA</h2><p class="doux">Elle travaille sur ta clé Claude' + (m.claude ? ' (branchée)' : ' (pas branchée)') + ', dans ton budget du jour : ' + usd(m.budget_jour) + '. Les deux se règlent dans le studio.</p></div><a class="btn" href="/studio" target="_blank" rel="noopener">Ouvrir le studio <span aria-hidden="true">↗</span></a></section>' +
      '<section class="carte-blanche"><div class="section-tete"><h2>Les boutiques en ligne</h2><p class="doux">Elles vivent sur ' + esc(S.d.hote || 'un projet Vercel public à part (créé à la première mise en ligne)') + ', une adresse par boutique (/b/nom/). Un domaine à toi se branche dans Vercel sur ce projet.</p></div></section></div>';
  }
  async function enregistrerVendeur(f) {
    const v = {}; ['prenom', 'nom', 'forme', 'entreprise', 'adresse', 'cp', 'ville', 'pays', 'siret', 'email', 'telephone', 'tva'].forEach((k) => { v[k] = f[k].value.trim(); });
    try { const r = await agir('vendeur', { vendeur: v }); S.d.vendeur = r.vendeur; S.d.vendeur_manque = r.vendeur_manque; toast('Vendeur enregistré', 'ok'); majCoquille(); rendreVue(); }
    catch (e) { toast(e.message, 'ko'); }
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
      try { await agir('connexion', { identifiant: f.identifiant.value.trim(), mdp: f.mdp.value }); S.etat = await lire('etat'); if (S.etat.ouvert) await charger(); rendre(); }
      catch (x) { err.textContent = x.message; err.hidden = false; b.disabled = false; }
      return;
    }
    if (t === 'creer') return creer(f);
    if (t === 'vendeur') return enregistrerVendeur(f);
    if (t === 'stripe') {
      try { const r = await agir('cle_stripe', { cle: f.cle.value }); S.d.stripe = r.stripe; toast('Stripe branché (' + (r.stripe.mode === 'test' ? 'mode test' : 'mode réel') + ')', 'ok'); majCoquille(); rendreVue(); }
      catch (x) { toast(x.message, 'ko'); }
      return;
    }
    if (t === 'commande') return enregistrerCommande(f);
  });
  document.addEventListener('input', (e) => {
    const p = e.target.closest('#panneau');
    if (p && e.target.closest('form, .photos, .formulaire')) {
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
  document.addEventListener('change', async (e) => {
    const t = e.target;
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
    if (act === 'deconnexion') { try { await agir('deconnexion'); } catch (x) { /* déjà sortie */ } arreterPompe(); S.etat = { connecte: false }; S.d = null; location.hash = ''; rendre(); return; }
    if (act === 'retirer-photo') { const i = Number(a.dataset.i); const p = S.photos.splice(i, 1)[0]; if (p) URL.revokeObjectURL(p.url); $('[data-vignettes]').innerHTML = vignettesDepot(); return; }
    if (act === 'recharger') { S.apercu.signature = null; majApercu(true); return; }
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
    if (act === 'message-clos' || act === 'repondre') { agir('message', { message: Number(a.dataset.id), statut: act === 'repondre' ? 'repondu' : 'clos' }).then(() => { if (act === 'message-clos') chargerMessages(); charger().then(majCoquille); }).catch((x) => toast(x.message, 'ko')); return; }
    if (act === 'stripe-retirer') { try { const r = await agir('cle_stripe_supprimer'); S.d.stripe = r.stripe; majCoquille(); rendreVue(); } catch (x) { toast(x.message, 'ko'); } return; }
    const b = S.b;
    if (!b) return;
    try {
      if (act === 'relancer') { const r = await agir('relancer', { id: b.id }); S.b = null; appliquer(r.boutique, true); demarrerSuivi(); return; }
      if (act === 'refaire') {
        const etape = a.dataset.etape, e2 = b.chaine.find((x) => x.id === etape), ag = S.d.equipe[e2.agent];
        if (!(await confirmer('Refaire « ' + e2.nom + ' » ?', ag.prenom + ' recommence, puis toutes les étapes suivantes.' + (b.publie_le ? ' La boutique reste en ligne telle quelle et se met à jour à la fin.' : '') + ' Tes retouches à la main sur ces étapes seront remplacées.', 'Refaire'))) return;
        const r = await agir('refaire', { id: b.id, etape }); S.b = null; appliquer(r.boutique, true); demarrerSuivi(); return;
      }
      if (act === 'publier') { const r = await agir('publier', { id: b.id }); S.b = null; appliquer(r.boutique, true); toast(r.publication, 'ok'); demarrerSuivi(); return; }
      if (act === 'pause') { const r = await agir('pause', { id: b.id, pause: b.statut !== 'pause' }); S.b = null; appliquer(r.boutique, true); toast(r.publication, 'ok'); demarrerSuivi(); return; }
      if (act === 'archiver') {
        if (!(await confirmer('Archiver ' + (b.nom || 'cette boutique') + ' ?', b.statut === 'en_ligne' ? 'Elle disparaît d\'internet à la prochaine publication. Ses commandes restent dans le Comptoir.' : 'Elle sort de la liste. Ses commandes restent dans le Comptoir.', 'Archiver', true))) return;
        await agir('archiver', { id: b.id }); await charger(); majCoquille(); location.hash = '#/'; return;
      }
    } catch (x) { toast(x.message, 'ko'); }
  });
  // déposer des photos sur la zone (glisser-déposer)
  document.addEventListener('dragover', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) { e.preventDefault(); z.classList.add('survol'); } });
  document.addEventListener('dragleave', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) z.classList.remove('survol'); });
  document.addEventListener('drop', (e) => { const z = e.target.closest && e.target.closest('[data-depot]'); if (z) { e.preventDefault(); z.classList.remove('survol'); ajouterFichiers(e.dataTransfer.files); } });
  document.addEventListener('keydown', (e) => {
    const z = e.target.closest && e.target.closest('[data-depot]');
    if (z && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); $('input', z).click(); }
    const tr = e.target.closest && e.target.closest('tr[data-commande]');
    if (tr && e.key === 'Enter') tr.click();
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.b && aSuivre(S.b)) { rafraichir(); demarrerSuivi(); } });
  window.addEventListener('beforeunload', (e) => { if (S.sale || S.creation) { e.preventDefault(); e.returnValue = ''; } });

  demarrer();
})();
