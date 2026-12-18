// La Bourse : la page de la salle des marchés (l'API : api/bourse.js). Tout ce qui s'affiche vient de la tour ou de
// Binance (les cours en direct, par le flux public de Binance) : le capital et ses intérêts composés, le régime du
// marché, les disjoncteurs, le cerveau (l'avis de chaque bureau sur la paire regardée), le débat, les positions, le
// journal des ordres, le banc d'essai, la mémoire. La page demande un passage par minute quand elle est ouverte.
(function () {
  'use strict';
  const API = '/api/bourse';
  const DONNEES = 'https://data-api.binance.vision';
  const FLUX = 'wss://data-stream.binance.vision/stream?streams=';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  // échapper, et garder un nombre collé à son unité (« 2,5 % », « 24 h », « 10 € ») au retour à la ligne
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])).replace(/(\d) (?=(%|€|h\b|j\b|R\b|min\b|ms\b|points\b))/g, '$1\u00a0');
  const nb = (x, d) => (Number(x) || 0).toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/\u202f|\u00a0/g, ' ');
  const eur = (x, d) => nb(x, d == null ? (Math.abs(x) < 0.1 && x !== 0 ? 3 : 2) : d) + ' €';
  const signe = (x) => (x > 0 ? '+' : x < 0 ? '−' : '');
  const eurS = (x, d) => signe(x) + eur(Math.abs(x), d);
  const pct = (x, d) => signe(x) + nb(Math.abs(x * 100), d == null ? (Math.abs(x) < 0.01 ? 2 : 1) : d) + ' %';
  const px = (x) => { const v = Number(x) || 0; return nb(v, v >= 100 ? 2 : v >= 1 ? 3 : v >= 0.01 ? 4 : 6); };
  const cls = (x) => (x > 0 ? 'hausse' : x < 0 ? 'baisse' : 'neutre');
  const nom = (p) => String(p || '').replace(/EUR$|USDC$/, '');
  const TZ = 'America/Guadeloupe';
  const heure = (t) => new Date(t).toLocaleTimeString('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
  const jourHeure = (t) => { const d = new Date(t); return d.toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short' }) + ' ' + heure(t); };
  const depuis = (t) => { const s = Math.max(0, (Date.now() - new Date(t)) / 1000); return s < 60 ? 'il y a ' + Math.round(s) + ' s' : s < 3600 ? 'il y a ' + Math.round(s / 60) + ' min' : s < 86400 ? 'il y a ' + Math.round(s / 3600) + ' h' : 'il y a ' + Math.round(s / 86400) + ' j'; };
  const attendre = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const ICO = {
    reglages: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>',
    pause: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    lecture: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
    stop: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v9"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/></svg>',
    fermer: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    tour: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l8 4-8 4-8-4z"/><path d="M4 7v10l8 4 8-4V7"/></svg>',
    signe: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17l5-6 4 3 7-9"/></svg>'
  };

  const S = { etat: null, d: null, info: null, focus: null, cours: {}, jour: {}, bougies: [], courbe: [], ws: null, cerveau: null, vus: null, minuteur: null, tiroir: false, envoi: false, banc: false, vueCourbe: 30 };

  /* ── parler à la tour ── */
  async function lire(op, p) {
    const r = await fetch(API + '?' + new URLSearchParams(Object.assign({ op }, p || {})).toString(), { credentials: 'same-origin', headers: { Accept: 'application/json' } });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && d.connexion) { S.etat = { connecte: false }; rendre(); throw new Error(d.erreur || 'Connecte-toi.'); }
    if (!r.ok) throw new Error(d.erreur || 'La Bourse ne répond pas (' + r.status + ').');
    return d;
  }
  async function agir(op, corps) {
    const r = await fetch(API, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(Object.assign({ op }, corps || {})) });
    const d = await r.json().catch(() => ({}));
    if (r.status === 401 && d.connexion) { S.etat = { connecte: false }; rendre(); throw new Error(d.erreur || 'Connecte-toi.'); }
    if (!r.ok) throw new Error(d.erreur || 'La Bourse ne répond pas (' + r.status + ').');
    return d;
  }
  function toast(texte, type) {
    const z = $('#toasts'); if (!z || !texte) return;
    const t = document.createElement('div'); t.className = 'toast ' + (type || ''); t.textContent = texte; z.appendChild(t);
    setTimeout(() => { t.classList.add('part'); setTimeout(() => t.remove(), 300); }, type === 'ko' ? 7000 : 4000);
  }
  function confirmer(titre, texte, bouton, danger) {
    return new Promise((ok) => {
      const m = document.createElement('div'); m.className = 'modale';
      m.innerHTML = '<div class="modale-carte" role="dialog" aria-modal="true"><h3>' + esc(titre) + '</h3><p>' + esc(texte) + '</p><div class="modale-actions"><button class="btn" data-r="non">Annuler</button><button class="btn ' + (danger ? 'rouge-plein' : 'noir') + '" data-r="oui">' + esc(bouton) + '</button></div></div>';
      document.body.appendChild(m);
      const fin = (v) => { m.remove(); document.removeEventListener('keydown', cl); ok(v); };
      const cl = (e) => { if (e.key === 'Escape') fin(false); };
      document.addEventListener('keydown', cl);
      m.addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) fin(b.dataset.r === 'oui'); else if (e.target === m) fin(false); });
      $('[data-r="oui"]', m).focus();
    });
  }

  function demander(titre, texte, valeur, bouton) {
    return new Promise((ok) => {
      const m = document.createElement('div'); m.className = 'modale';
      m.innerHTML = '<form class="modale-carte" role="dialog" aria-modal="true"><h3>' + esc(titre) + '</h3><p>' + esc(texte) + '</p><label class="champ"><input name="v" inputmode="decimal" value="' + esc(valeur) + '"></label><div class="modale-actions"><button type="button" class="btn" data-r="non">Annuler</button><button class="btn noir" type="submit">' + esc(bouton) + '</button></div></form>';
      document.body.appendChild(m);
      const fin = (v) => { m.remove(); ok(v); };
      m.addEventListener('click', (e) => { if (e.target.closest('[data-r="non"]') || e.target === m) fin(null); });
      m.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); e.stopPropagation(); fin(m.querySelector('input').value); });
      const i = m.querySelector('input'); i.focus(); i.select();
    });
  }

  /* ── démarrage ── */
  async function demarrer() {
    try { S.etat = await lire('etat'); } catch (e) { S.etat = { connecte: false, erreur: e.message }; }
    if (S.etat.connecte && S.etat.ouvert) { try { await charger(); } catch (e) { toast(e.message, 'ko'); } }
    rendre();
  }
  async function charger() {
    const r = await lire('salle');
    S.info = r; S.d = r.salle;
    if (S.d && !S.focus) S.focus = choisirFocus();
  }
  function choisirFocus() {
    const d = S.d;
    if (d.positions && d.positions.length) return d.positions[0].paire;
    if (d.decision && d.decision.meilleure) return d.decision.meilleure.paire;
    return (d.salle.paires || [])[0] || 'BTCEUR';
  }
  function rendre() {
    const app = $('#app');
    arreterDirect();
    if (S.cerveau) { S.cerveau.detruire(); S.cerveau = null; }
    if (!S.etat || !S.etat.connecte) { app.innerHTML = vueConnexion(); return; }
    if (!S.etat.ouvert) { app.innerHTML = '<div class="plein-centre"><div class="carte-seule">' + marque() + '<p>La Bourse n\'est pas ouverte sur ce compte. Demande à Louis.</p><button class="btn" data-action="deconnexion">Changer de compte</button></div></div>'; return; }
    if (!S.d) { app.innerHTML = vueOuverture(); return; }
    app.innerHTML = coquille() + vueSalle();
    majSalle(true);
    demarrerDirect();
  }
  const marque = () => '<a class="marque" href="/" title="Retour à la tour"><span class="marque-signe">' + ICO.signe + '</span>Bourse<small>Salle des marchés</small></a>';

  /* ── la porte ── */
  function vueConnexion() {
    return '<div class="plein-centre"><form class="carte-seule" data-form="connexion" novalidate>' + marque() +
      '<p class="doux">La salle des marchés de la tour. Connecte-toi avec ton compte du studio.</p>' +
      '<label class="champ"><span>Identifiant</span><input name="identifiant" autocomplete="username" required></label>' +
      '<label class="champ"><span>Mot de passe</span><input name="mdp" type="password" autocomplete="current-password" required></label>' +
      '<button class="btn noir grand" type="submit">Entrer</button><p class="erreur" hidden></p></form></div>';
  }

  /* ── l'ouverture de la salle ── */
  function vueOuverture() {
    const P = S.info.profils;
    const carte = (k) => '<label class="profil"><input type="radio" name="profil" value="' + k + '"' + (k === 'equilibre' ? ' checked' : '') + '><b>' + esc(P[k].nom) + '</b><span>' + nb(P[k].risque * 100, 0) + ' % risqué par position<br>entre en régime ' + esc(P[k].regimes.join(', ')) + '<br>pause à −' + nb(P[k].dd_pause * 100, 0) + ' %, arrêt à −' + nb(P[k].dd_arret * 100, 0) + ' %</span></label>';
    return '<div class="plein-centre"><form class="ouverture" data-form="creer">' +
      '<div class="ouverture-tete">' + marque() + '<h1>Ouvrir la salle des marchés</h1><p>Quinze agents achètent et revendent des cryptomonnaies au comptant sur Binance, en euros. Chaque position est une part du capital du moment : tout ce qui est gagné est réinvesti tout seul. On commence en simulation, sur les vrais cours.</p></div>' +
      '<div class="faits"><div><b>0,10 %</b><span>de frais par ordre, comptés comme chez Binance</span></div><div><b>1 h</b><span>une décision à chaque bougie d\'une heure, un stop toujours posé</span></div><div><b>0</b><span>retrait possible : la clé que tu brancheras plus tard ne pourra que trader</span></div></div>' +
      '<div class="ouverture-corps">' +
      '<label class="champ"><span>Capital de départ (fictif)</span><input name="capital" inputmode="decimal" value="10"><small>Le même montant que tu mettrais en vrai : 10 € suffisent (Binance demande 5 € par ordre au minimum).</small></label>' +
      '<div class="champ"><span>Profil de risque</span><div class="profils quatre">' + ['prudent', 'equilibre', 'offensif', 'audacieux'].map(carte).join('') + '</div></div>' +
      '<div class="champ"><span>Le cerveau</span><div class="encadre">' +
      '<label class="case"><input type="checkbox" name="pilote" checked data-bascule="manuel"> <span><b>La pilote automatique</b> : Apolline règle les paires, le rythme, le sprint, le stratège IA et la mise à ta place, et apprend de chaque trade de son témoin. Ton profil reste le plafond.</span></label><div class="manuel" hidden>' +
      '<label class="case"><input type="checkbox" name="ia" checked> <span><b>Brancher le stratège IA</b> : Claude Haiku 5.5 lit la veille et juge chaque achat, avec les principes de la bibliothèque. Budget de 3 € par mois au plus, compté au centime ; une copie de la salle sans IA mesure ce qu\'il rapporte.</span></label>' +
      '<label class="case"><input type="checkbox" name="sprint"> <span><b>Brancher le sprint</b> : les poussées de 5 minutes, gardées 2 heures au plus (branché d\'office en Audacieux).</span></label>' +
      '<label class="champ" style="margin-top:4px"><span>Rythme des passages</span><select name="rythme">' + Object.keys(S.info.rythmes || {}).map((k) => '<option value="' + esc(k) + '">' + esc(S.info.rythmes[k].nom) + ' · ≈ ' + eur(S.info.rythmes[k].infra_usd / 1.1, 2) + ' de calcul par mois</option>').join('') + '</select><small>Analyser plus souvent ne veut pas dire trader plus souvent : sur 20 secondes, les frais d\'un aller-retour dépassent presque toujours le mouvement.</small></label>' +
      '</div></div></div>' +
      '<div class="ligne-actions"><button class="btn noir grand" type="submit">Ouvrir la salle en simulation</button><span class="doux">Le passage au réel se fait plus tard, dans les réglages.</span></div><p class="erreur" style="color:var(--baisse)" hidden></p></div></form></div>';
  }

  /* ── la barre du haut ── */
  function coquille() {
    const d = S.d, s = d.salle;
    const reel = s.mode === 'reel';
    const arret = d.protections && d.protections.arret;
    const etat = arret ? '<span class="pastille baisse"><i></i>Disjoncté</span>' : s.actif ? '<span class="pastille hausse vive"><i></i>En marche</span>' : '<span class="pastille ambre"><i></i>En pause</span>';
    return '<header class="barre"><div class="barre-haut">' + marque() + '<span class="espace"></span>' +
      (reel ? '<span class="pastille noire"><i></i>Réel</span>' : '<span class="pastille cobalt">Simulation</span>') + '<span id="etat-salle">' + etat + '</span>' +
      '<div class="horloge"><b id="horloge">--:--:--</b><span id="dernier-passage">…</span></div>' +
      '<div class="barre-droite"><a class="btn fantome" href="/" title="Retour à la tour">' + ICO.tour + '<span class="txt">La tour</span></a>' +
      '<button class="btn" data-action="' + (s.actif ? 'pause' : 'reprendre') + '"' + (arret ? ' disabled' : '') + '>' + (s.actif ? ICO.pause + '<span class="txt">Pause</span>' : ICO.lecture + '<span class="txt">Reprendre</span>') + '</button>' +
      '<button class="btn rouge" data-action="tout_vendre">' + ICO.stop + '<span class="txt">Tout vendre</span></button>' +
      '<button class="btn" data-action="reglages" aria-label="Réglages">' + ICO.reglages + '<span class="txt">Réglages</span></button></div></div>' +
      '<nav class="bande" id="bande" aria-label="Les cours">' + s.paires.map((p) => '<button class="cours' + (p === S.focus ? ' choisie' : '') + '" data-focus="' + esc(p) + '"><b>' + esc(nom(p)) + '</b><span class="px" data-px="' + esc(p) + '">' + (S.cours[p] ? px(S.cours[p]) : '…') + '</span><span class="var" data-var="' + esc(p) + '"></span></button>').join('') + '</nav></header>';
  }

  /* ── la salle ── */
  function panneau(id, titre, couleur, classe, corps, meta) {
    return '<section class="p ' + (classe || '') + '" id="' + id + '"><header class="p-tete"><span class="etiq" style="--c:' + (couleur || 'var(--encre)') + '">' + esc(titre) + '</span><span class="meta" id="' + id + '-meta">' + (meta || '') + '</span></header><div class="p-corps" id="' + id + '-corps">' + (corps || '') + '</div></section>';
  }
  function vueSalle() {
    const eq = S.d.equipe;
    return '<main class="salle">' +
      panneau('k-capital', 'Capital', 'var(--cobalt)', 's3') +
      panneau('k-composes', 'Intérêts composés', 'var(--hausse)', 's3') +
      panneau('k-regime', 'Régime du marché', eq.aurele.couleur, 's3') +
      panneau('k-risque', 'Risque · Garance', eq.garance.couleur, 's3') +
      '<section class="p cerveau" id="cerveau"><header class="p-tete"><span class="etiq" style="--c:var(--cobalt)">Le cerveau · six bureaux, une décision</span><span class="meta" id="cerveau-meta"></span></header><div class="p-corps"><div class="cerveau-grille" id="cerveau-grille">' +
      '<div class="colonne gauche"><div class="colonne-tete"><span>Les bureaux</span><span>avis · poids</span></div><div class="bureaux" id="bureaux"></div></div>' +
      '<div class="scene" id="scene"><i class="coin hg"></i><i class="coin hd"></i><i class="coin bg"></i><i class="coin bd"></i><div class="scene-haut"><div class="onglets-paires" id="onglets"></div><span class="etiq" id="scene-t"></span></div><div class="scene-bas" id="scene-bas"></div></div>' +
      '<div class="colonne droite"><div class="colonne-tete"><span>Décisions et ordres</span><span>Céleste · Eliott</span></div><div class="decisions" id="decisions"></div></div>' +
      '</div></div></section>' +
      panneau('pilote', 'La pilote · Apolline', (eq.apolline || {}).couleur || 'var(--encre)', 's12') +
      panneau('g-prix', 'Prix', 'var(--encre)', 's5', '<div class="graphe" id="graphe-prix" style="height:300px"><div class="graphe-info" id="prix-info"></div><canvas></canvas></div>') +
      panneau('g-courbe', 'Courbe du capital', 'var(--cobalt)', 's4', '<div class="graphe" id="graphe-courbe" style="height:300px"><div class="graphe-info" id="courbe-info"></div><canvas></canvas></div>', '<span class="choix" id="choix-courbe"><button data-jours="1">24 h</button><button data-jours="7">7 j</button><button data-jours="30" class="actif">30 j</button><button data-jours="365">Tout</button></span>') +
      panneau('debat', 'Le débat', eq.achille.couleur, 's3') +
      panneau('veille', 'La veille · Ulysse', eq.ulysse.couleur, 's5') +
      panneau('stratege', 'Le stratège IA · Céleste', 'var(--cobalt)', 's4') +
      panneau('cout', 'Ce que coûte le cerveau', 'var(--ambre)', 's3') +
      panneau('positions', 'Positions ouvertes · Eliott', eq.eliott.couleur, 's5') +
      panneau('journal', 'Journal des ordres', 'var(--encre)', 's4') +
      panneau('banc', 'Banc d\'essai', eq.heloise.couleur, 's3') +
      panneau('sprint', 'Le sprint · Zélie', eq.zelie.couleur, 's5') +
      panneau('chasse', 'La chasse · Diane', (eq.diane || {}).couleur || 'var(--ambre)', 's7') +
      panneau('bibliotheque', 'La bibliothèque des agents', 'var(--encre)', 's12') +
      '<section class="p s12" id="memoire"><header class="p-tete"><span class="etiq" style="--c:' + eq.heloise.couleur + '">Mémoire · Héloïse · qui voit juste</span><span class="meta" id="memoire-meta"></span></header><div class="p-corps" id="memoire-corps"></div></section>' +
      '<section class="pied" id="pied"></section>' +
      '</main>';
  }
  function majSalle(premiere) {
    const d = S.d;
    if (!d) return;
    $('#k-capital-corps').innerHTML = vueCapital();
    $('#k-composes-corps').innerHTML = vueComposes();
    $('#k-regime-corps').innerHTML = vueRegime();
    $('#k-risque-corps').innerHTML = vueRisque();
    $('#onglets').innerHTML = vueOnglets();
    $('#bureaux').innerHTML = vueBureaux();
    $('#decisions').innerHTML = vueDecisions();
    $('#scene-bas').innerHTML = vueVerdict();
    $('#scene-t').textContent = d.analyse ? 'Analyse de ' + heure(d.analyse.t) : 'En attente de la première analyse';
    $('#cerveau-meta').textContent = d.analyse ? 'bougie d\'une heure terminée · ' + depuis(d.analyse.t) : '';
    $('#debat-corps').innerHTML = vueDebat();
    $('#debat-meta').textContent = nom(S.focus);
    $('#positions-corps').innerHTML = vuePositions();
    $('#positions-meta').textContent = d.positions.length + ' / ' + ((d.resume && d.resume.places) || 1) + ' place' + (((d.resume && d.resume.places) || 1) > 1 ? 's' : '');
    $('#journal-corps').innerHTML = vueJournal();
    $('#journal-meta').textContent = (d.stats ? d.stats.positions : 0) + ' positions fermées';
    $('#banc-corps').innerHTML = vueBanc();
    $('#memoire-corps').innerHTML = vueMemoire();
    $('#memoire-meta').textContent = nb(d.memoire.jugees || 0, 0) + ' heures jugées · seuil d\'achat ' + (d.memoire.seuil_plus > 0 ? 'relevé de ' + nb(d.memoire.seuil_plus, 2) : d.memoire.seuil_plus < 0 ? 'abaissé de ' + nb(-d.memoire.seuil_plus, 2) : 'normal');
    $('#pied').innerHTML = vuePied();
    $('#veille-corps').innerHTML = vueVeille();
    $('#veille-meta').textContent = d.veille && d.veille.le ? 'relevée ' + depuis(d.veille.le) : '';
    $('#stratege-corps').innerHTML = vueStratege();
    $('#stratege-meta').textContent = d.ia && d.ia.actif ? (d.ia.dernier ? 'dernier appel ' + depuis(d.ia.dernier) : 'branché') : 'débranché';
    $('#cout-corps').innerHTML = vueCout();
    $('#cout-meta').textContent = d.couts && d.couts.projection_mois_eur != null ? '≈ ' + eur((d.couts.projection_mois_eur || 0) + (d.couts.infra_mois_eur || 0)) + ' / mois' : '';
    $('#sprint-corps').innerHTML = vueSprint();
    $('#pilote-corps').innerHTML = vuePilote();
    $('#pilote-meta').textContent = d.pilote && d.pilote.actif ? 'aux commandes' + (d.pilote.revue_le ? ' · revue ' + depuis(d.pilote.revue_le) : '') : 'coupée : réglages à la main';
    $('#chasse-corps').innerHTML = vueChasse();
    $('#chasse-meta').textContent = 'observe sans acheter' + (d.chasse && d.chasse.le ? ' · relevé ' + depuis(d.chasse.le) : '');
    $('#sprint-meta').textContent = d.sprint && d.sprint.actif ? 'branché · ' + ((d.rythmes || {})[d.salle.rythme] || {}).court : 'débranché';
    if (premiere || !$('#bibliotheque-corps .principe')) { if (S.biblio) majBiblio(); else chargerBiblio(); }
    majBarre();
    dessinerTout();
    majCerveau(premiere);
    signalerNouveautes(premiere);
  }
  function majBarre() {
    const b = $('.barre');
    if (!b || !S.d) return;
    const n = document.createElement('div'); n.innerHTML = coquille();
    b.replaceWith(n.firstChild);
    majCours();
    tic();
  }

  /* ── le capital ── */
  function vueCapital() {
    const r = S.d.resume;
    if (!r) return '<div class="vide">Le premier passage arrive.</div>';
    return '<div class="grand-chiffre">' + nb(r.capital, 2) + '<small>€</small></div>' +
      '<div class="sous-chiffre"><span class="' + cls(r.gain) + '">' + eurS(r.gain) + '</span><span class="' + cls(r.gain) + '">' + pct(r.gain_pct) + '</span><span class="doux">×' + nb(r.multiple, 3) + ' depuis ' + new Date(S.d.salle.demarre_le).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + '</span></div>' +
      '<canvas class="etincelle" id="etincelle"></canvas>' +
      '<div class="mesures"><div><span>En euros</span><b>' + eur(r.caisse) + '</b></div><div><span>En position</span><b>' + eur(r.expose) + '</b></div><div><span>Mise</span><b>' + eur(r.mise) + '</b></div><div><span>Plus haut</span><b>' + eur(r.pic) + '</b></div></div>';
  }
  function vueComposes() {
    const d = S.d, r = d.resume, st = d.stats || {};
    if (!r) return '';
    const pal = d.paliers || [];
    const ici = pal.findIndex((p) => p.jusqu_a == null || r.capital < p.jusqu_a);
    const p = pal[ici] || pal[pal.length - 1];
    const bas = ici > 0 ? pal[ici - 1].jusqu_a : 0;
    const f = p && p.jusqu_a ? Math.max(0, Math.min(1, (r.capital - bas) / (p.jusqu_a - bas))) : 1;
    const reinvesti = st.pnl || 0;
    return '<div class="paliers"><div class="texte-court">Chaque position est une part du capital du moment : ce qui est gagné repart tout seul, ce qui est perdu réduit la mise suivante. Rien n\'est jamais retiré.</div>' +
      '<div><div class="sous-chiffre" style="margin:0 0 6px"><span><b>' + (p ? p.positions : 1) + '</b> position' + ((p && p.positions > 1) ? 's' : '') + ' à la fois</span>' + (p && p.jusqu_a ? '<span class="doux">jusqu\'à ' + eur(p.jusqu_a, 0) + '</span>' : '<span class="doux">palier le plus haut</span>') + '</div>' +
      '<div class="palier-barre"><i style="width:' + (f * 100).toFixed(1) + '%"></i></div><div class="palier-reperes" style="margin-top:5px"><span>' + eur(bas, 0) + '</span><span>' + (p && p.jusqu_a ? eur(p.jusqu_a, 0) + ' : ' + (pal[ici + 1] ? pal[ici + 1].positions : p.positions) + ' positions' : '') + '</span></div></div>' +
      '<div class="mesures" style="margin-top:4px"><div><span>Gains réinvestis</span><b class="' + cls(reinvesti) + '">' + eurS(reinvesti) + '</b></div><div><span>Frais payés</span><b>' + eur(st.frais || 0) + '</b></div><div><span>Positions</span><b>' + (st.positions || 0) + '</b></div><div><span>Réussite</span><b>' + (r.reussite != null ? pct(r.reussite, 0).replace('+', '') : '—') + '</b></div></div></div>';
  }
  /* ── le régime ── */
  function vueRegime() {
    const a = S.d.analyse;
    if (!a) return '<div class="vide">Aurèle attend la première bougie terminée.</div>';
    const g = a.regime;
    const x = Math.max(0, Math.min(1, (g.score + 1) / 2));
    const mot = { haussier: 'Haussier', neutre: 'Neutre', baissier: 'Baissier' }[g.etat] || g.etat;
    const P = S.d.salle.profils[S.d.salle.profil];
    const permis = P && P.regimes.indexOf(g.etat) >= 0;
    return '<div class="etat-grand ' + (g.etat === 'haussier' ? 'hausse' : g.etat === 'baissier' ? 'baisse' : '') + '">' + mot + ' <span class="mono" style="font-size:13px;color:var(--doux)">' + (g.score >= 0 ? '+' : '') + nb(g.score, 2) + '</span></div>' +
      '<div class="jauge"><div class="jauge-ticks"></div><div class="jauge-rail"></div><div class="jauge-curseur" style="left:' + (x * 100).toFixed(1) + '%"></div></div><div class="jauge-legende"><span>Baissier</span><span>Neutre</span><span>Haussier</span></div>' +
      '<ul class="liste-faits">' + (g.args || []).slice(0, 4).map((x2) => '<li style="--c:' + (x2.s > 0 ? 'var(--hausse)' : 'var(--baisse)') + '">' + esc(x2.texte) + '</li>').join('') + '</ul>' +
      '<p class="texte-court" style="margin-top:10px">' + (permis ? 'Le profil ' + esc(P.nom.toLowerCase()) + ' peut acheter dans ce régime.' : 'Le profil ' + esc((P || {}).nom || '').toLowerCase() + ' reste en euros dans ce régime.') + '</p>';
  }
  /* ── le risque ── */
  function vueRisque() {
    const d = S.d, r = d.resume, P = d.salle.profils[d.salle.profil], pr = d.protections || {};
    if (!r || !P) return '';
    const baisse = Math.max(0, r.baisse || 0);
    const echelle = P.dd_arret * 1.1;
    const jour = d.jour && d.jour.debut > 0 ? Math.max(0, 1 - r.capital / d.jour.debut) : 0;
    const echJ = P.perte_jour * 1.25;
    let etat = '<span class="pastille hausse">Tout est armé</span>';
    if (pr.arret) etat = '<span class="pastille baisse">Disjoncteur coupé</span>';
    else if (pr.pause_jusqu && Date.now() < pr.pause_jusqu) etat = '<span class="pastille ambre">Pause jusqu\'à ' + esc(jourHeure(pr.pause_jusqu)) + '</span>';
    const repos = Object.keys(pr.repos || {}).filter((p) => pr.repos[p] > Date.now());
    return '<div class="risque-lignes"><div>' + etat + '</div>' +
      '<div class="risque-ligne"><div><span>Baisse depuis le plus haut</span><b>' + pct(-baisse) + '</b></div><div class="risque-barre"><i style="width:' + Math.min(100, baisse / echelle * 100).toFixed(1) + '%"></i>' + seuil(P.dd_pause / echelle, 'pause ' + nb(P.dd_pause * 100, 0) + ' %') + seuil(P.dd_arret / echelle, 'arrêt ' + nb(P.dd_arret * 100, 0) + ' %') + '</div></div>' +
      '<div class="risque-ligne"><div><span>Perte du jour</span><b>' + pct(-jour) + '</b></div><div class="risque-barre"><i style="width:' + Math.min(100, jour / echJ * 100).toFixed(1) + '%"></i>' + seuil(P.perte_jour / echJ, 'plafond ' + nb(P.perte_jour * 100, 0) + ' %') + '</div></div>' +
      '<p class="texte-court">Chaque position risque au plus ' + nb(P.risque * 100, 0) + '\u00a0% du capital' + (pr.raison && pr.pause_jusqu > Date.now() ? ' · ' + esc(pr.raison) : '') + (repos.length ? ' · au repos : ' + repos.map(nom).join(', ') : '') + '</p></div>';
  }

  function seuil(f, texte) { return '<div class="seuil' + (f > 0.6 ? ' fin' : '') + '" style="left:' + (f * 100).toFixed(1) + '%"><span>' + esc(texte) + '</span></div>'; }

  /* ── le cerveau ── */
  function analyseFocus() { const a = S.d.analyse; return a && a.paires ? a.paires[S.focus] : null; }
  function vueOnglets() {
    const a = S.d.analyse;
    return S.d.salle.paires.map((p) => { const c = a && a.paires && a.paires[p] ? a.paires[p].conviction : null; return '<button class="onglet' + (p === S.focus ? ' choisie' : '') + '" data-focus="' + esc(p) + '">' + esc(nom(p)) + (c != null ? '<em class="' + cls(c) + '">' + (c >= 0 ? '+' : '') + nb(c, 2) + '</em>' : '') + '</button>'; }).join('');
  }
  function vueBureaux() {
    const d = S.d, af = analyseFocus(), eq = d.equipe;
    const DU = { regime: 'aurele', tendance: 'mael', momentum: 'livia', moyenne: 'octave', cassure: 'zelie', flux: 'soren' };
    const fi = d.memoire.fiabilite || {};
    return d.ordre_bureaux.map((k) => {
      const a = eq[DU[k]], b = af ? af.bureaux[k] : null, sc = b ? b.score : 0;
      const g = sc >= 0 ? 50 : 50 + sc * 50, w = Math.abs(sc) * 50;
      return '<div class="bureau" data-bureau="' + k + '" style="--c:' + a.couleur + '"><div><div class="bureau-nom"><i></i>' + esc(d.bureaux[k]) + '</div><div class="bureau-agent">' + esc(a.prenom) + '</div></div><div class="bureau-score ' + cls(sc) + '">' + (b ? (sc >= 0 ? '+' : '') + nb(sc, 2) : '—') + '</div>' +
        '<div class="bureau-barre"><i style="left:' + g.toFixed(1) + '%;width:' + w.toFixed(1) + '%"></i></div><div class="bureau-poids"><span>poids <b>' + nb((d.memoire.poids || {})[k] || 1, 2) + '</b></span><span>confiance ' + (b ? nb(b.conf * 100, 0) + ' %' : '—') + '</span><span>fiabilité ' + (fi[k] ? (fi[k].correlation >= 0 ? '+' : '') + nb(fi[k].correlation, 2) : '—') + '</span></div></div>';
    }).join('');
  }
  function vueVerdict() {
    const d = S.d, af = analyseFocus(), dec = d.decision;
    if (!af) return '<div class="phrase">' + esc(dec ? dec.phrase : 'Céleste attend la première bougie d\'une heure terminée.') + '</div>';
    const c = af.conviction, seuil = dec ? dec.seuil : null;
    const tenue = d.positions.find((p) => p.paire === S.focus);
    let mot = 'Attente', cl = '';
    if (tenue) { mot = 'Tenue'; cl = 'cobalt'; }
    else if (dec && dec.ordres && dec.ordres.some((o) => o.type === 'achat' && o.paire === S.focus)) { mot = 'Achat'; cl = 'hausse'; }
    else if (c < -0.15) { mot = 'Vendeur'; cl = 'baisse'; }
    else if (seuil != null && c >= seuil) { mot = 'Au-dessus du seuil'; cl = 'cobalt'; }
    return '<div class="etiq">Conviction ' + esc(nom(S.focus)) + '</div><div class="conviction ' + cls(c) + '">' + (c >= 0 ? '+' : '−') + nb(Math.abs(c), 2) + '</div>' +
      '<div class="verdict"><span class="pastille ' + cl + '">' + mot + '</span>' + (seuil != null ? '<span class="etiq">seuil d\'achat ' + nb(seuil, 2) + '</span>' : '') + '</div>' +
      (dec ? '<div class="phrase">' + esc(dec.phrase) + '</div>' : '');
  }
  function vueDecisions() {
    const j = (S.d.journal || []).slice(0, 14);
    if (!j.length) return '<div class="vide" style="padding:12px">Rien encore : le premier ordre s\'affichera ici.</div>';
    const TYPES = { achat: 'Achat', gain: 'Vente gagnante', perte: 'Vente perdante', gestion: 'Gestion', protection: 'Protection', erreur: 'À voir', info: 'Info', ia: 'Stratège IA', pilote: 'La pilote' };
    return j.map((x, i) => '<div class="decision ' + esc(x.type) + '" data-i="' + i + '"><div class="decision-tete"><b>' + esc(TYPES[x.type] || x.type) + (x.paire ? ' · ' + esc(nom(x.paire)) : '') + '</b><span>' + esc(jourHeure(x.t)) + '</span></div><p>' + esc(x.texte) + '</p></div>').join('');
  }
  async function majCerveau(premiere) {
    const af = analyseFocus();
    const donnees = { bureaux: af ? Object.fromEntries(Object.keys(af.bureaux).map((k) => [k, Object.assign({}, af.bureaux[k], { poids: (S.d.memoire.poids || {})[k] || 1 })])) : {}, conviction: af ? af.conviction : 0 };
    if (!S.cerveau && premiere) {
      try {
        const m = await import('/assets/bourse/cerveau.js');
        const eq = S.d.equipe, DU = { regime: 'aurele', tendance: 'mael', momentum: 'livia', moyenne: 'octave', cassure: 'zelie', flux: 'soren' };
        if (!$('#scene')) return;
        S.cerveau = m.creer($('#cerveau-grille'), $('#scene'), { couleurs: S.d.ordre_bureaux.map((k) => eq[DU[k]].couleur), lignesBureaux: () => $$('#bureaux .bureau'), lignesDecisions: () => $$('#decisions .decision') });
      } catch (e) { console.warn('cerveau', e); }
    }
    if (S.cerveau) S.cerveau.maj(donnees);
  }
  // les nouveaux ordres font courir une impulsion du cœur vers leur ligne
  function signalerNouveautes(premiere) {
    const j = S.d.journal || [];
    const cles = j.map((x) => x.t + x.type + (x.paire || ''));
    if (!S.vus || premiere) { S.vus = new Set(cles); return; }
    j.slice(0, 14).forEach((x, i) => {
      const k = x.t + x.type + (x.paire || '');
      if (S.vus.has(k)) return;
      S.vus.add(k);
      const el = $$('#decisions .decision')[i]; if (el) el.classList.add('neuve');
      if (S.cerveau && ['achat', 'gain', 'perte'].indexOf(x.type) >= 0) S.cerveau.impulsion(i, x.type === 'perte' ? '#D9363E' : x.type === 'gain' ? '#078C5F' : '#1F4DFF');
    });
  }

  /* ── le débat ── */
  function vueDebat() {
    const af = analyseFocus(), eq = S.d.equipe;
    if (!af) return '<div class="vide">Le débat commence à la première analyse.</div>';
    const DU = { regime: 'aurele', tendance: 'mael', momentum: 'livia', moyenne: 'octave', cassure: 'zelie', flux: 'soren' };
    const max = Math.max(0.05, ...af.debat.pour.concat(af.debat.contre).map((x) => x.force));
    const arg = (x) => '<div class="argument"><p>' + esc(x.texte) + '</p><div class="argument-pied" style="--c:' + eq[DU[x.bureau]].couleur + '"><span>' + esc(S.d.bureaux[x.bureau]) + '</span><span class="argument-force"><i style="width:' + (x.force / max * 100).toFixed(0) + '%"></i></span></div></div>';
    return '<div class="debat"><div><div class="debat-tete"><b class="hausse">Pour</b><span>Achille</span></div>' + (af.debat.pour.length ? af.debat.pour.map(arg).join('') : '<div class="vide">Aucun argument pour.</div>') + '</div>' +
      '<div><div class="debat-tete"><b class="baisse">Contre</b><span>Noor</span></div>' + (af.debat.contre.length ? af.debat.contre.map(arg).join('') : '<div class="vide">Aucun argument contre.</div>') + '</div></div>';
  }

  /* ── les positions ── */
  function vuePositions() {
    const ps = S.d.positions;
    if (!ps.length) return '<div class="vide">Aucune position ouverte : tout le capital attend en euros.' + (S.d.decision ? '<br>' + esc(S.d.decision.phrase) : '') + '</div>';
    const PH = { initiale: 'Initiale', securisee: 'Sécurisée', suiveuse: 'Suiveuse' };
    return '<div class="defile"><table class="tableau"><thead><tr><th>Paire</th><th class="d">Entrée</th><th class="d">Prix</th><th class="d">Latent</th><th class="d">R</th><th class="d">Stop</th><th class="d">Objectif</th><th>Phase</th></tr></thead><tbody>' +
      ps.map((p) => { const prix = S.cours[p.paire] || p.prix; const lat = p.quantite * prix - p.cout; const r = p.stop0 && p.entree > p.stop0 ? (prix - p.entree) / (p.entree - p.stop0) : p.r;
        return '<tr><td class="nom"><button class="btn fantome" style="height:22px;padding:0 4px" data-focus="' + esc(p.paire) + '">' + esc(p.nom) + '</button>' + (p.voie === 'sprint' ? '<span class="phase sprint">Sprint</span>' : '') + (p.ia ? '<span class="phase ia" title="' + esc(p.ia.raison || '') + '">IA ' + (p.ia.taille !== 1 ? '×' + nb(p.ia.taille, 1) : 'ok') + '</span>' : '') + '<div class="pale" style="font-size:10.5px">' + esc(jourHeure(p.ouverte_le)) + ' · ' + eur(p.cout) + '</div></td><td class="d">' + px(p.entree) + '</td><td class="d" data-px="' + esc(p.paire) + '">' + px(prix) + '</td><td class="d ' + cls(lat) + '">' + eurS(lat) + '<div style="font-size:10.5px">' + pct(lat / p.cout) + '</div></td><td class="d ' + cls(r) + '">' + (r >= 0 ? '+' : '') + nb(r, 2) + '</td><td class="d">' + px(p.stop) + (p.stop_chez_binance ? '<div class="pale" style="font-size:10px">chez Binance</div>' : '') + '</td><td class="d">' + px(p.cible) + '</td><td><span class="phase ' + esc(p.phase) + '">' + esc(PH[p.phase] || p.phase) + '</span></td></tr>'; }).join('') + '</tbody></table></div>';
  }
  /* ── le journal ── */
  function vueJournal() {
    const j = S.d.journal || [];
    if (!j.length) return '<div class="vide">Le journal se remplit à chaque ordre.</div>';
    const T = { achat: 'Achat', gain: 'Gain', perte: 'Perte', gestion: 'Gestion', protection: 'Garde', erreur: 'À voir', info: 'Info', ia: 'IA', pilote: 'Pilote' };
    return '<div class="defile journal">' + j.slice(0, 60).map((x) => '<div class="journal-ligne ' + esc(x.type) + '"><time>' + esc(jourHeure(x.t)) + '</time><span class="type">' + esc(T[x.type] || x.type) + '</span><p>' + esc(x.texte) + '</p></div>').join('') + '</div>';
  }
  /* ── le banc d'essai ── */
  function vueBanc() {
    const tout = S.d.banc || {};
    const sprint = S.vueBanc === 'sprint';
    const b = sprint ? (tout.sprint || {}) : tout;
    const m = b.mesures;
    const choix = '<div class="choix" style="margin-bottom:10px"><button data-vue-banc="fond" class="' + (!sprint ? 'actif' : '') + '">Fond · 1 h</button><button data-vue-banc="sprint" class="' + (sprint ? 'actif' : '') + '">Sprint · 5 min</button></div>';
    if (sprint) {
      if (!m) return choix + '<p class="texte-court">Rejoue le sprint seul sur 30 jours de bougies de 5 minutes de Binance : poussée détectée à la clôture, achat à l\'ouverture suivante, frais, glissement, stops serrés et sortie au temps. Sans la veille ni l\'avis horaire, que l\'historique n\'a pas.</p><div class="ligne-actions" style="margin-top:12px"><button class="btn noir" data-action="banc_sprint"' + (S.banc ? ' disabled' : '') + '>' + (S.banc ? 'Calcul en cours…' : 'Lancer sur 30 jours') + '</button></div>';
      return choix + '<div class="banc-tete"><div><span>Le sprint</span><b class="' + cls(m.rendement) + '">' + pct(m.rendement) + '</b></div><div><span>Bitcoin seul</span><b class="' + cls(m.bitcoin) + '">' + pct(m.bitcoin) + '</b></div><div><span>Baisse max</span><b>' + pct(-m.baisse_max) + '</b></div></div>' +
        '<div class="banc-pied"><div><span>Sprints</span>' + m.positions + '</div><div><span>Réussite</span>' + (m.reussite != null ? nb(m.reussite * 100, 0) + ' %' : '—') + '</div><div><span>Espérance</span>' + (m.esperance_r != null ? (m.esperance_r >= 0 ? '+' : '') + nb(m.esperance_r, 2) + ' R' : '—') + '</div><div><span>Frais</span>' + eur(m.frais || 0) + '</div></div>' +
        '<p class="note">' + esc(m.jours + ' jours de bougies de 5 minutes, profil ' + ((S.d.salle.profils[b.profil] || {}).nom || '') + ', 10 € au départ. ' + (m.positions ? '' : 'Aucun sprint : aucune poussée ne passait le filtre des frais (un aller-retour ne doit pas dépasser 35 % du risque).')) + '</p>' +
        '<div class="ligne-actions" style="margin-top:8px"><button class="btn" data-action="banc_sprint"' + (S.banc ? ' disabled' : '') + '>' + (S.banc ? 'Calcul en cours…' : 'Relancer') + '</button><span class="pale mono" style="font-size:10.5px">' + esc(depuis(b.le)) + '</span></div>';
    }
    if (!m) return choix + '<p class="texte-court">Rejoue la machine heure par heure sur l\'historique de Binance (frais et glissement compris, décision à la clôture, ordre à l\'ouverture suivante), puis compare avec Bitcoin.</p><div class="ligne-actions" style="margin-top:12px"><button class="btn noir" data-action="banc"' + (S.banc ? ' disabled' : '') + '>' + (S.banc ? 'Calcul en cours…' : 'Lancer sur 90 jours') + '</button></div>';
    return choix + '<div class="banc-tete"><div><span>La machine</span><b class="' + cls(m.rendement) + '">' + pct(m.rendement) + '</b></div><div><span>Bitcoin seul</span><b class="' + cls(m.bitcoin) + '">' + pct(m.bitcoin) + '</b></div><div><span>Baisse max</span><b>' + pct(-m.baisse_max) + '</b></div></div>' +
      '<div class="banc-graphe graphe" id="graphe-banc"><canvas></canvas></div>' +
      '<div class="banc-pied"><div><span>Positions</span>' + m.positions + '</div><div><span>Réussite</span>' + (m.reussite != null ? nb(m.reussite * 100, 0) + ' %' : '—') + '</div><div><span>Espérance</span>' + (m.esperance_r != null ? (m.esperance_r >= 0 ? '+' : '') + nb(m.esperance_r, 2) + ' R' : '—') + '</div><div><span>Exposé</span>' + nb(m.exposition * 100, 0) + ' %</div></div>' +
      '<p class="note">' + esc(m.jours + ' jours, du ' + new Date(m.du).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' au ' + new Date(m.au).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', profil ' + (S.d.salle.profils[b.profil] || {}).nom + ', 10 € au départ, ' + b.paires.length + ' paires. Le passé ne promet rien : il montre comment la machine se comporte.') + '</p>' +
      '<div class="ligne-actions" style="margin-top:8px"><button class="btn" data-action="banc"' + (S.banc ? ' disabled' : '') + '>' + (S.banc ? 'Calcul en cours…' : 'Relancer') + '</button><span class="pale mono" style="font-size:10.5px">' + esc(depuis(b.le)) + '</span></div>';
  }
  /* ── la mémoire ── */
  function vueMemoire() {
    const d = S.d, fi = d.memoire.fiabilite || {}, eq = d.equipe;
    const DU = { regime: 'aurele', tendance: 'mael', momentum: 'livia', moyenne: 'octave', cassure: 'zelie', flux: 'soren' };
    return '<div class="memoire">' + d.ordre_bureaux.map((k) => { const f = fi[k] || { correlation: 0, avis: 0, poids: 1 }; return '<div style="--c:' + eq[DU[k]].couleur + '"><div class="memoire-nom"><i></i>' + esc(d.bureaux[k]) + '</div><div class="memoire-poids">×' + nb(f.poids, 2) + ' <small>poids</small></div><div class="memoire-ic">corrélation avec la suite : ' + (f.correlation >= 0 ? '+' : '') + nb(f.correlation, 3) + '</div></div>'; }).join('') + '</div>';
  }
  /* ── la bande du bas ── */
  function vuePied() {
    const d = S.d, st = d.stats || {}, r = d.resume || {}, bat = d.battement || {};
    const dur = st.positions ? st.heures / st.positions : null;
    const cases = [
      ['Positions fermées', st.positions || 0, (st.gagnantes || 0) + ' gagnées · ' + (st.perdantes || 0) + ' perdues'],
      ['Réussite', r.reussite != null ? nb(r.reussite * 100, 0) + ' %' : '—', 'part des positions gagnantes'],
      ['Espérance', r.esperance_r != null ? (r.esperance_r >= 0 ? '+' : '') + nb(r.esperance_r, 2) + ' R' : '—', 'gain moyen en risque pris'],
      ['Résultat', eurS(st.pnl || 0), 'frais déduits'],
      ['Meilleure', st.meilleure ? eurS(st.meilleure.pnl) : '—', st.meilleure ? nom(st.meilleure.paire) : ''],
      ['Pire', st.pire ? eurS(st.pire.pnl) : '—', st.pire ? nom(st.pire.paire) : ''],
      ['Durée moyenne', dur != null ? nb(dur, 1) + ' h' : '—', 'par position'],
      ['Passage', bat.duree_ms != null ? nb(bat.duree_ms, 0) + ' ms' : '—', bat.ok === false ? (bat.erreurs || [])[0] || 'erreur' : 'carnet ' + (bat.releves && bat.releves.carnet_ms != null ? bat.releves.carnet_ms + ' ms' : '—')]
    ];
    return cases.map((c) => '<div><span>' + esc(c[0]) + '</span><b class="' + (/^[+−]/.test(String(c[1])) ? (String(c[1])[0] === '+' ? 'hausse' : 'baisse') : '') + '">' + esc(c[1]) + '</b><small>' + esc(c[2]) + '</small></div>').join('');
  }

  /* ── la veille ── */
  function jauge(v) { const x = Math.max(0, Math.min(100, Number(v) || 0)); return '<div class="jauge" role="img" aria-label="' + x + ' sur 100"><i style="left:' + x + '%"></i></div>'; }
  function dans(t) {
    const m = Math.round((Date.parse(t) - Date.now()) / 60000);
    if (m < 0) return 'il y a ' + (m > -60 ? -m + ' min' : Math.round(-m / 60) + ' h');
    return m < 60 ? 'dans ' + m + ' min' : m < 1440 ? 'dans ' + Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : 'le ' + jourHeure(t);
  }
  function vueVeille() {
    const v = S.d.veille;
    if (!v || !v.le) return '<div class="vide">La veille se relève au prochain passage du cron (chaque minute) : titres des rédactions pros, annonces de Binance, dérivés, peur et avidité, calendrier américain.</div>';
    const pf = v.peur, der = v.derives || {}, btc = der.BTCEUR;
    const macro = (v.macro || []).find((m) => Date.parse(m.le) >= Date.now() - 30 * 60000);
    const k = (t, val, sous, c) => '<div class="vk"><span>' + esc(t) + '</span><b class="' + (c || '') + '">' + val + '</b><small>' + sous + '</small></div>';
    const cases = [
      pf ? k('Peur et avidité', esc(pf.valeur) + '<i>/100</i>', esc(pf.libelle) + (pf.hier != null ? ' · hier ' + esc(pf.hier) : ''), pf.valeur <= 25 ? 'baisse' : pf.valeur >= 75 ? 'hausse' : '') : k('Peur et avidité', '—', 'indisponible'),
      btc && btc.funding != null ? k('Financement BTC', (btc.funding >= 0 ? '+' : '−') + nb(Math.abs(btc.funding * 100), 4) + ' %', btc.funding >= 0 ? 'les acheteurs à levier paient (8 h)' : 'les vendeurs à découvert paient (8 h)', btc.funding > 0.0005 ? 'baisse' : '') : k('Financement BTC', '—', 'indisponible'),
      btc && btc.oi_var24 != null ? k('Positions BTC 24 h', pct(btc.oi_var24), 'positions ouvertes sur les dérivés', cls(btc.oi_var24)) : k('Positions BTC 24 h', '—', 'indisponible'),
      macro ? k('Chiffre américain', esc(dans(macro.le)), esc(macro.titre), Math.abs(Date.parse(macro.le) - Date.now()) < 20 * 60000 ? 'baisse' : '') : k('Chiffre américain', '—', 'rien à fort impact d\'ici la fin de la semaine')
    ];
    const lignes = (S.d.salle.paires || []).filter((p) => der[p]).slice(0, 8).map((p) => { const x = der[p]; return '<tr><td class="nom">' + esc(nom(p)) + '</td><td class="d ' + (x.funding > 0.0005 ? 'baisse' : '') + '">' + (x.funding != null ? (x.funding >= 0 ? '+' : '−') + nb(Math.abs(x.funding * 100), 4) + ' %' : '—') + '</td><td class="d ' + cls(x.oi_var24 || 0) + '">' + (x.oi_var24 != null ? pct(x.oi_var24) : '—') + '</td><td class="d">' + (x.ls != null ? nb(x.ls, 2) : '—') + '</td></tr>'; }).join('');
    const items = (v.items || []).slice(0, 10).map((x) => '<li class="' + (x.grave ? 'grave' : x.ton < 0 ? 'neg' : x.ton > 0 ? 'pos' : '') + '"><time>' + esc(depuis(x.le).replace('il y a ', '')) + '</time><div>' + (/^https?:\/\//.test(x.lien || '') ? '<a href="' + esc(x.lien) + '" target="_blank" rel="noopener noreferrer">' + esc(x.titre) + '</a>' : '<span class="titre">' + esc(x.titre) + '</span>') + '<span class="src">' + esc(x.source) + (x.paires.length ? ' · ' + x.paires.map((p) => '<b>' + esc(nom(p)) + '</b>').join(' ') : '') + (x.grave ? ' · <b class="baisse">grave</b>' : '') + (x.recoupement ? ' · <span class="rc ' + esc(x.recoupement) + '" title="' + esc(x.recoupement === 'seul' ? 'Une seule rédaction : une rumeur tant que rien ne la confirme (A6)' : x.recoupement === 'recoupe' ? 'Une autre rédaction dit la même chose' : 'Annonce officielle de Binance') + '">' + (x.recoupement === 'seul' ? 'rumeur' : x.recoupement === 'recoupe' ? 'recoupé' : 'officiel') + '</span>' : '') + '</span></div></li>').join('');
    const src = v.sources || {}, noms = Object.keys(src), ok = noms.filter((n) => src[n].ok);
    const ko = noms.filter((n) => !src[n].ok).map((n) => n + ' : ' + (src[n].erreur || 'erreur')).join(' ; ');
    return '<div class="vks">' + cases.join('') + '</div>' + (pf ? jauge(pf.valeur) : '') +
      (lignes ? '<table class="tableau derives"><thead><tr><th>Dérivés</th><th class="d">Financement 8 h</th><th class="d">Positions 24 h</th><th class="d">Long / short</th></tr></thead><tbody>' + lignes + '</tbody></table>' : '') +
      '<ul class="titres">' + (items || '<li><div class="vide">Aucun titre récent.</div></li>') + '</ul>' +
      '<p class="note" title="' + esc(ko) + '">' + ok.length + ' source' + (ok.length > 1 ? 's' : '') + ' sur ' + noms.length + ' à jour' + (ko ? ' · en panne : ' + esc(ko.split(' : ')[0]) + (noms.length - ok.length > 1 ? ' et ' + (noms.length - ok.length - 1) + ' autre' + (noms.length - ok.length > 2 ? 's' : '') : '') : '') + '. Les titres sont lus pour leur ton, jamais suivis comme des ordres.</p>';
  }

  /* ── le stratège IA ── */
  const codes = (l) => (l || []).length ? '<span class="codes">' + l.map((c) => '<button class="code" data-principe="' + esc(c) + '" title="Voir le principe ' + esc(c) + '">' + esc(c) + '</button>').join('') + '</span>' : '';
  function vueStratege() {
    const x = S.d.ia;
    const rep = x && x.reperes ? x.reperes.haiku.demande : ((S.info.reperes_ia || {}).haiku || {}).demande;
    const pl = S.d.pilote;
    if ((!x || !x.actif) && pl && pl.actif) return '<p class="texte-court">Branché, le stratège prend la voix de Claude avec les ' + (S.biblio ? S.biblio.principes.length : 59) + ' principes de la bibliothèque : il lit la veille, fait le point chaque heure et juge chaque achat proposé. C\'est Apolline qui décide de le brancher, quand il peut se payer.</p>' +
      '<p class="note">' + esc((pl.ia && pl.ia.texte) || 'Apolline le juge à la prochaine revue.') + '</p>' + (x && x.cout_total_eur ? '<p class="note">Déjà dépensé : ' + eur(x.cout_total_eur) + ' depuis le premier branchement.</p>' : '');
    if (!x || !x.actif) return '<p class="texte-court">Branché, le stratège prend la voix de Claude avec les ' + (S.biblio ? S.biblio.principes.length : 55) + ' principes de la bibliothèque. Il lit la veille, fait le point chaque heure et juge chaque achat proposé par les bureaux : il peut refuser, réduire de moitié, ou grossir de moitié en profil Audacieux. Les stops et les disjoncteurs restent maîtres.</p>' +
      '<p class="note">Son coût est compté au centime dans un budget mensuel. Repère : environ ' + eur(rep || 1) + ' par mois avec Claude Haiku 5.5, appelé seulement quand il y a quelque chose à juger.</p><div class="ligne-actions" style="margin-top:10px"><button class="btn noir" data-action="ia_on">Brancher le stratège</button></div>' + (x && x.cout_total_eur ? '<p class="note">Déjà dépensé : ' + eur(x.cout_total_eur) + ' pour ' + x.appels_total + ' appels.</p>' : '');
    const part = x.budget_eur > 0 ? Math.min(1, x.cout_mois_eur / x.budget_eur) : 0;
    const pt = x.point;
    const HUM = { offensive: ['hausse', 'Offensive'], neutre: ['', 'Neutre'], defensive: ['ambre', 'Défensive'] };
    const erreur = x.erreur && x.erreur_le && Date.now() - Date.parse(x.erreur_le) < 3 * 3600000 ? '<p class="note baisse">' + esc(x.erreur) + '. La salle décide en calcul seul en attendant.</p>' : '';
    const vs = (x.verdicts || []).slice(0, 3).map((v) => '<div class="verdict-ia"><div class="vi-tete"><b>' + esc(nom(v.paire)) + '</b><span class="pastille ' + (v.decision === 'passer' ? 'baisse' : 'hausse') + '">' + (v.decision === 'passer' ? 'Refusé' : v.taille !== 1 ? 'Acheté ×' + nb(v.taille, 1) : 'Validé') + '</span>' + (v.voie === 'sprint' ? '<span class="phase sprint">Sprint</span>' : '') + '<span class="pale mono">' + esc(jourHeure(v.t)) + ' · ' + v.confiance + ' %</span></div><p>' + esc(v.raison) + '</p><p class="vi-voix"><b class="hausse">Achille</b> ' + esc(v.pour) + '</p><p class="vi-voix"><b class="baisse">Noor</b> ' + esc(v.contre) + '</p>' + codes(v.principes) + '</div>').join('');
    return '<div class="ia-tete"><span class="pastille cobalt">' + esc(x.modele_nom) + '</span><span class="mono doux">' + eur(x.cout_mois_eur) + ' sur ' + eur(x.budget_eur, x.budget_eur % 1 ? 2 : 0) + ' ce mois · ' + x.appels_mois + ' appel' + (x.appels_mois > 1 ? 's' : '') + '</span></div><div class="budget"><i style="width:' + (part * 100).toFixed(1) + '%" class="' + (part > 0.85 ? 'plein' : '') + '"></i></div>' + erreur +
      (pt ? '<div class="point"><div class="vi-tete"><span class="etiq">Le point de ' + esc(heure(pt.t)) + '</span><span class="pastille ' + (HUM[pt.humeur] || HUM.neutre)[0] + '">' + (HUM[pt.humeur] || HUM.neutre)[1] + '</span></div><p>' + esc(pt.lecture) + '</p>' + (pt.a_surveiller.length ? '<ul class="surveiller">' + pt.a_surveiller.map((a) => '<li>' + esc(a) + '</li>').join('') + '</ul>' : '') + codes(pt.principes) + '</div>' : '<div class="vide">Le premier point arrive à la prochaine heure terminée.</div>') +
      (vs ? '<div class="verdicts"><span class="etiq">Derniers achats jugés</span>' + vs + '</div>' : '<div class="vide" style="margin-top:8px">Aucun achat proposé depuis le branchement.</div>');
  }

  /* ── ce que coûte le cerveau ── */
  function vueCout() {
    const c = S.d.couts || {}, x = S.d.ia, o = S.d.ombre, r = S.d.resume || {};
    const ry = (S.d.rythmes || {})[S.d.salle.rythme] || {};
    const ligne = (a, b, sous, cl) => '<div class="cl"><span>' + esc(a) + '</span><b class="' + (cl || '') + '">' + b + '</b>' + (sous ? '<small>' + sous + '</small>' : '') + '</div>';
    let h = '<div class="couts">' +
      ligne('Calcul de la tour', '≈ ' + eur(c.infra_mois_eur || 0) + ' / mois', 'rythme ' + esc(ry.court || '') + ', avant le crédit du plan Vercel Pro') +
      (x ? ligne('Stratège IA', eur(c.cout_mois_eur || 0) + ' ce mois', x.actif ? 'projeté : ' + eur(c.projection_mois_eur || 0) + ' / mois' : 'débranché') : ligne('Stratège IA', '—', 'jamais branché')) +
      (c.pct_necessaire_mois != null ? ligne('Pour se payer', nb(c.pct_necessaire_mois * 100, 1) + ' % / mois', 'du capital (' + eur(r.capital || 0) + ') à gagner en plus, chaque mois') : '') + '</div>';
    if (o) {
      const ecart = c.ecart_eur || 0, net = c.net_eur;
      h += '<div class="duel"><div><span>Avec l\'IA</span><b>' + eur(r.capital || 0) + '</b></div><div><span>Sans l\'IA</span><b>' + eur(o.capital) + '</b></div><div><span>Écart</span><b class="' + cls(ecart) + '">' + eurS(ecart) + '</b></div></div>';
      const avis = c.jours != null && c.jours < 3 ? 'Moins de 3 jours de recul depuis le branchement : trop tôt pour dire si l\'IA rapporte.' :
        c.capital_pivot_eur ? 'Au rythme mesuré, l\'IA rapporte ' + pct(c.apport_mois_pct) + ' par mois : elle se paie à partir de ' + eur(c.capital_pivot_eur, 0) + ' de capital.' :
        'Elle n\'a encore rien rapporté de mesurable face à l\'ombre' + (net != null ? ' (net de sa facture : ' + eurS(net) + ')' : '') + '. À ce capital, sa facture pèse plus que ce qu\'elle peut changer.';
      h += '<p class="note">' + esc(avis) + '</p>';
    }
    const rep = (x && x.reperes) || S.info.reperes_ia;
    if (rep) h += '<details class="reperes"><summary>Repères : l\'IA appelée plus souvent</summary><table class="tableau"><thead><tr><th>Modèle</th><th class="d">À la demande</th><th class="d">Chaque minute</th><th class="d">Toutes les 20 s</th></tr></thead><tbody>' + Object.keys(rep).map((k) => '<tr><td>' + esc(rep[k].nom.replace('Claude ', '')) + '</td><td class="d">' + eur(rep[k].demande, 0) + '</td><td class="d">' + eur(rep[k].minute, 0) + '</td><td class="d">' + eur(rep[k].vingt_secondes, 0) + '</td></tr>').join('') + '</tbody></table><p class="note">Par mois. Appeler un modèle à chaque passage multiplie la facture sans changer les frais de Binance : la tour ne l\'appelle que quand un achat est proposé, et une fois par heure.</p></details>';
    return h;
  }

  /* ── le sprint ── */
  function vueSprint() {
    const sp = S.d.sprint || {}, e = sp.etat, R = sp.regles || {}, G = sp.gestion || {};
    const regles = 'Une poussée : sortie du plus haut de 2 h, volume ×' + nb(R.vol_x || 3, 0) + ', ' + nb((R.acheteurs || 0.55) * 100, 0) + ' % d\'acheteurs pressés. Stop à 1,5 ATR de 5 min (' + nb((R.stop_min || 0.008) * 100, 1) + ' à ' + nb((R.stop_max || 0.03) * 100, 0) + ' %), objectif ' + nb(G.objectif_r || 3, 0) + ' R, ' + nb(G.temps_max_h || 2, 0) + ' h au plus. Refusé si l\'aller-retour dépasse ' + nb((R.cout_max_r || 0.35) * 100, 0) + ' % du risque.';
    const pilote = S.d.pilote && S.d.pilote.actif;
    if (!sp.actif && pilote) {
      const vs = S.d.pilote.voies.sprint;
      return (e ? '<p class="mono doux" style="font-size:11px;margin-bottom:8px">Dernier regard ' + esc(depuis(e.t)) + ' · ' + e.vus + ' paires lues · en observation</p>' : '') + '<p class="texte-court">Zélie regarde toujours, mais le sprint est en observation : Apolline ne le joue que sur son témoin, sur papier. ' + esc(vs.raison ? cap(vs.raison) + '.' : '') + '</p><p class="note">' + esc(regles) + '</p>';
    }
    if (!sp.actif) return '<p class="texte-court">La voie rapide de Zélie : elle regarde les bougies de 5 minutes à chaque passage et n\'achète qu\'une poussée franche, gardée quelques heures au plus.</p><p class="note">' + esc(regles) + '</p><div class="ligne-actions" style="margin-top:10px"><button class="btn noir" data-action="sprint_on">Brancher le sprint</button><button class="btn" data-action="banc_sprint_voir">Banc du sprint</button></div>';
    const lignes = e && e.meilleurs ? e.meilleurs.map((c) => '<tr><td class="nom">' + esc(nom(c.paire)) + '</td><td class="d">×' + nb(c.volx || 0, 1) + '</td><td class="d">' + nb((c.acheteurs || 0) * 100, 0) + ' %</td><td class="' + (c.ok ? 'hausse' : 'doux') + '" style="white-space:normal;padding-left:12px">' + esc(c.ok ? 'poussée' : (c.raisons || [])[0] || '') + '</td></tr>').join('') : '';
    return (e ? '<p class="mono doux" style="font-size:11px;margin-bottom:8px">Dernier regard ' + esc(depuis(e.t)) + ' · ' + e.vus + ' paires lues</p>' : '<div class="vide">Le premier regard arrive au prochain passage.</div>') +
      (lignes ? '<table class="tableau"><thead><tr><th>Paire</th><th class="d">Volume</th><th class="d">Pressés</th><th style="padding-left:12px">État</th></tr></thead><tbody>' + lignes + '</tbody></table>' : '') +
      (e && e.achat ? '<p class="note hausse">Sprint lancé sur ' + esc(nom(e.achat.paire)) + ' : ' + esc(e.achat.raison) + '</p>' : e && e.refus ? '<p class="note">Pas de sprint : ' + esc(e.refus) + '.</p>' : '') +
      '<p class="note">' + esc(regles) + '</p><div class="ligne-actions" style="margin-top:8px">' + (pilote ? '' : '<button class="btn" data-action="sprint_off">Débrancher</button>') + '<button class="btn" data-action="banc_sprint_voir">Banc du sprint</button></div>';
  }

  /* ── la pilote : Apolline règle tout, mesure chaque voie sur son témoin, apprend ses leçons et les lève ── */
  function vuePilote() {
    const pl = S.d.pilote;
    if (!pl) return '<div class="vide">La pilote arrive au prochain passage.</div>';
    if (!pl.actif) return '<p class="texte-court">La pilote est coupée : tu règles la salle à la main. Rallumée, Apolline règle les paires, le rythme, les voies qui jouent, le stratège IA et la mise, sous le plafond de ton profil, et apprend de chaque trade de son témoin.</p><div class="ligne-actions" style="margin-top:10px"><button class="btn noir" data-action="pilote_on">Rendre les commandes à Apolline</button></div>';
    const g = pl.regles || {}, prof = ((S.d.salle.profils || {})[S.d.salle.profil] || {}).nom || '';
    const jour = (x) => new Date(x).toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short' });
    const ETAT = { jeu: ['hausse', 'En jeu'], demi: ['ambre', 'Demi-mise'], observation: ['', 'Observation'] };
    // la moyenne par trade, frais compris ; la solidité (le t de Student) reste au survol
    const mesure = (m) => m && m.n ? '<b class="' + cls(m.moy) + '" title="t de Student : ' + nb(m.t, 2) + '">' + pct(m.moy, 2) + '</b><small>' + m.n + ' trade' + (m.n > 1 ? 's' : '') + '</small>' + (m.reussite != null ? '<small>' + nb(m.reussite * 100, 0) + ' % gagnants</small>' : '') : '<b class="pale">—</b><small>pas de mesure</small>';
    const suite = (v) => {
      const x = pl.voies[v], m = x.mesure || {};
      if (x.etat === 'observation') return 'Revient quand ses ' + (g.retour_n || 15) + ' derniers trades gagnent' + (m.recents != null ? ' (aujourd\'hui : ' + pct(m.recents, 2) + ')' : '') + '.';
      if (x.etat === 'demi') return 'Pleine mise quand son gain se confirme sur ' + (g.jeu_n || 30) + ' trades, observation si elle perd nettement.';
      return 'Repasse à demi-mise si son gain faiblit.';
    };
    // une voie : son nom, son état, sa mesure, et sur la ligne d'en dessous ce qui la fera changer
    const rangee = (titre, qui, pastille, chiffre, quoi) => '<div class="pl-voie"><div class="pl-nom"><b>' + esc(titre) + '</b><small>' + esc(qui) + '</small></div>' + pastille + '<div class="pl-chiffre">' + chiffre + '</div><p class="pl-quoi">' + esc(quoi) + '</p></div>';
    const ligneVoie = (titre, qui, v) => { const x = pl.voies[v], e = ETAT[x.etat] || ETAT.observation; return rangee(titre, qui, '<span class="pastille ' + e[0] + '">' + e[1] + '</span>', mesure(x.mesure), suite(v)); };
    const ch = pl.chasse || {};
    const IA = { essai: ['ambre', 'À l\'essai'], gardee: ['hausse', 'Gardé'], coupee: ['', 'Coupé'], trop_cher: ['', 'Trop cher'], sans_cle: ['', 'Sans clé'], attente: ['', 'En attente'] };
    const ia = pl.ia || {}, ie = IA[ia.etat] || ['', 'À voir'];
    const iaSuite = ia.etat === 'trop_cher' ? 'Essai seul dès ' + nb(ia.capital_min, 0) + ' € de capital : sa facture ne doit pas dépasser 2 % par mois.' : ia.etat === 'essai' && ia.essai ? 'Jugé contre l\'ombre le ' + jour(Date.parse(ia.essai.debut) + (g.ia_essai_j || 14) * 86400000) + ' : gardé s\'il rapporte plus qu\'il ne coûte.' : ia.etat === 'coupee' && ia.retente ? 'Nouvel essai le ' + jour(ia.retente) + '.' : ia.etat === 'gardee' ? 'Rejugé chaque mois contre l\'ombre.' : ia.etat === 'attente' ? 'Branché quand une voie jouera.' : ia.etat === 'sans_cle' ? 'Clé Anthropic absente des variables Vercel.' : '';
    const voies = '<div class="pl-voies">' +
      ligneVoie('Le fond', 'Céleste et les six bureaux, chaque heure', 'fond') + ligneVoie('Le sprint', 'Zélie, les poussées de 5 minutes', 'sprint') +
      rangee('La chasse', 'Diane, les cascades', '<span class="pastille">Observation</span>', ch.n ? '<b class="' + cls(ch.moyenne) + '">' + pct(ch.moyenne || 0, 2) + '</b><small>' + ch.n + ' chasse' + (ch.n > 1 ? 's' : '') + '</small>' : '<b class="pale">—</b><small>aucune chasse</small>', 'Achète à partir de ' + (ch.seuil || 50) + ' chasses en gain.') +
      rangee('Le stratège IA', 'Céleste avec Claude Haiku', '<span class="pastille ' + ie[0] + '">' + ie[1] + '</span>', '<b>≈ ' + eur(ia.cout_mois_eur || 0) + '</b><small>par mois</small>', iaSuite) +
      '</div>';
    const h = pl.histoire, tem = pl.temoin, mz = pl.mesures || {};
    const bilan = (m, nom, j) => (m && m.n ? m.n + ' ' + nom + (m.n > 1 ? 's' : '') + ' sur ' + j + ' jours (' + pct(m.moy, 2) + ')' : 'aucun ' + nom + ' sur ' + j + ' jours');
    const point = (x) => (/\.$/.test(x) ? x : x + '.');
    const histoire = !h ? 'L\'histoire (90 jours de fond, 60 jours de sprint) se rejoue au prochain passage du cron.' : h.erreur ? 'L\'histoire n\'a pas pu se rejouer (' + h.erreur + ') : nouvel essai dans quelques heures.' : 'Histoire rejouée le ' + jour(h.le) + ' : ' + bilan(h.fond, 'trade de fond', h.jours_fond).replace('trade de fonds', 'trades de fond') + ', ' + bilan(h.sprint, 'sprint', h.jours_sprint) + '.';
    const temoin = tem ? ' Le témoin (' + nb(g.temoin_capital || 1000, 0).replace(/ /g, '\u00a0') + ' € fictifs, sans filtre ni IA) a fermé ' + tem.fermes + ' trade' + (tem.fermes > 1 ? 's' : '') + ' depuis le ' + point(jour(tem.depuis)) : '';
    const mise = pl.mise || {};
    const miseTxt = mise.facteur < 1 ? 'mise : ' + nb(mise.facteur * 100, 0) + ' % (' + (mise.raison === 'relance' ? 'relance' : 'dans le creux') + ')' : 'mise : 100 % du profil ' + prof.toLowerCase();
    const lec = (pl.lecons || []).map((l) => {
      const pv = l.preuve || {}, ct = l.controle || {};
      if (l.etat !== 'active') return '<li class="levee"><b>' + esc(cap(l.texte)) + '</b><span>Levée le ' + esc(jour(l.levee_le)) + ' : ' + esc(l.raison_levee || '') + '.</span></li>';
      return '<li><b>' + esc(cap(l.texte)) + '</b><span>' + pct(pv.moy || 0, 2) + ' par trade sur ' + (pv.n || 0) + ', contre ' + pct(pv.ailleurs || 0, 2) + ' ailleurs · hasard : ' + nb((pv.hasard || 0) * 100, 1) + ' sur 100 · apprise le ' + esc(jour(l.nee_le)) + '</span><span>' + (ct.n ? 'Le témoin y est retourné ' + ct.n + ' fois depuis : ' + pct(ct.moy, 2) + ' en moyenne.' : 'Le témoin continue d\'y entrer pour vérifier.') + '</span></li>';
    }).join('');
    const nActives = (pl.lecons || []).filter((l) => l.etat === 'active').length;
    const decs = (pl.decisions || []).slice(0, 8).map((x) => '<li><time>' + esc(Date.now() - Date.parse(x.t) > 20 * 3600000 ? jour(x.t) : heure(x.t)) + '</time><div><span class="titre">' + esc(x.texte) + '</span></div></li>').join('');
    const r = pl.reel;
    const reel = r ? '<div class="pl-pied"><span class="etiq">Le réel</span>' + r.criteres.map((c) => '<span class="' + (c.ok ? 'ok' : 'non') + '">' + (c.ok ? 'atteint · ' : 'pas encore · ') + esc(c.texte) + '</span>').join('') + '<span class="doux">' + (r.atteints ? 'Les critères de la tour sont atteints : le passage au réel reste ta décision, dans les réglages.' : 'Les critères de la tour avant d\'envisager le réel. Apolline ne passe jamais en réel seule.') + '</span></div>' : '';
    return '<div class="pilote">' +
      '<div><div class="pl-tete"><span class="etiq">Les voies</span><span class="mono doux">' + esc(miseTxt) + '</span></div>' + voies + '<p class="note">' + esc(histoire + temoin) + '</p></div>' +
      '<div><div class="pl-tete"><span class="etiq">Ce que la salle a appris</span><span class="mono doux">' + nActives + ' leçon' + (nActives > 1 ? 's' : '') + ' en vigueur</span></div>' + (lec ? '<ul class="lecons">' + lec + '</ul>' : '<p class="pl-vide">Aucune leçon pour l\'instant. Il en faut la preuve : ' + (g.lecon_n || 25) + ' trades au moins dans une même condition (un régime, une séance, le week-end, un chiffre américain, une rumeur, une paire), une perte nette, et moins de ' + nb((g.lecon_p || 0.02) * 100, 0) + ' chances sur 100 que le hasard l\'explique.</p>') + '<p class="note">Une leçon interdit à la salle d\'entrer dans la condition. Le témoin, lui, continue d\'y entrer : quand il montre qu\'elle ne perd plus, la leçon tombe.</p></div>' +
      '<div><div class="pl-tete"><span class="etiq">Ce qu\'Apolline a changé</span></div><ul class="titres pl-dec">' + (decs || '<li><time></time><div><span class="titre doux">Rien encore.</span></div></li>') + '</ul></div>' +
      '</div>' + reel;
  }
  const cap = (x) => String(x || '').charAt(0).toUpperCase() + String(x || '').slice(1);

  /* ── la chasse de Diane : elle observe les cascades sans acheter ── */
  function vueChasse() {
    const ch = S.d.chasse || {}, M = ch.mesure || {}, c = ch.cumul, seuil = ch.seuil || { n: 50 };
    const k = (t, val, sous, cl) => '<div class="vk"><span>' + esc(t) + '</span><b class="' + (cl || '') + '">' + val + '</b><small>' + sous + '</small></div>';
    const jour = (x) => new Date(x).toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short' });
    const cases = [
      k('Sur un an', pct(M.moyenne || 0, 2), esc((M.chasses || 0) + ' chasses, frais compris'), 'baisse'),
      k('Au hasard', pct(M.hasard || 0, 2), 'mêmes paires, mêmes sorties'),
      k('En direct', c && c.n ? pct(c.moyenne || 0, 2) : '—', c && c.n ? esc(c.n + ' chasse' + (c.n > 1 ? 's' : '') + ' depuis le ' + jour(c.depuis)) : 'aucune chasse finie', c && c.n ? (c.moyenne > 0 ? 'hausse' : 'baisse') : ''),
      k('Elle achète ?', 'Non', esc('pas avant ' + seuil.n + ' chasses en gain'))
    ];
    const etats = (ch.scan || []).slice().sort((a, b) => (b.ok - a.ok) || (b.chute_1h - a.chute_1h)).slice(0, 6).map((x) => '<tr><td class="nom">' + esc(nom(x.paire)) + '</td><td class="d ' + (x.chute_1h >= 0.015 ? 'baisse' : '') + '">' + (x.chute_1h > 0 ? '−' + nb(x.chute_1h * 100, 1) + ' %' : '0 %') + '</td><td class="' + (x.ok ? 'hausse' : x.etat === 'calme' ? 'doux' : '') + '" style="padding-left:12px" title="' + esc(x.detail || '') + '">' + esc(x.etat) + '</td></tr>').join('');
    const NIV = { seul: ['rumeur', 'ambre'], recoupe: ['recoupée', 'baisse'], officiel: ['officielle', 'noire'], aucune: ['sans titre', ''] };
    const obs = (ch.obs || []).slice(0, 5).map((x) => {
      const n = NIV[x.nouvelle] || NIV.aucune;
      const fin = x.etat === 'finie' ? '<b class="' + (x.ret > 0 ? 'hausse' : 'baisse') + '">' + pct(x.ret, 2) + '</b> après frais (' + esc(x.raison) + ')' : x.etat === 'en_cours' ? 'en cours, suivie sans acheter' : 'données manquantes';
      return '<li class="' + (x.nouvelle === 'recoupe' || x.nouvelle === 'officiel' ? 'neg' : '') + '"><time>' + esc(Date.now() - Date.parse(x.le) > 20 * 3600000 ? jour(x.le) : heure(x.le)) + '</time><div><span class="titre"><b>' + esc(nom(x.paire)) + '</b> · −' + nb(x.chute * 100, 1) + ' % en ' + esc(x.duree_min) + ' min, volume ×' + nb(x.volx || 0, 1) + '</span><span class="src"><span class="pastille ' + n[1] + '">' + n[0] + '</span> ' + (x.titre ? esc(String(x.titre).slice(0, 90)) + ' · ' : '') + fin + '</span></div></li>';
    }).join('');
    return '<div class="vks">' + cases.join('') + '</div>' +
      (etats ? '<table class="tableau derives"><thead><tr><th>Paire</th><th class="d">Chute sur 1 h</th><th style="padding-left:12px">État</th></tr></thead><tbody>' + etats + '</tbody></table>' : '<div class="vide" style="margin-top:10px">' + (ch.le ? 'Relevé fait, mais pas encore assez de bougies de 5 minutes pour juger (il en faut 26 heures).' : 'Le premier relevé arrive au prochain passage (toutes les 5 minutes).') + '</div>') +
      '<ul class="titres">' + (obs || '<li><time></time><div><span class="titre doux">Aucune cascade notée pour l\'instant.</span></div></li>') + '</ul>' +
      '<p class="note">Diane observe sans acheter. Sur un an et ' + esc(M.contrats || 8) + ' contrats Binance, acheter le premier rebond après une cascade a rendu ' + pct(M.moyenne || 0, 2) + ' par chasse après frais, pas mieux qu\'au hasard. Elle note chaque cascade, d\'où venait la panique (rumeur isolée, nouvelle recoupée, annonce officielle) et ce que la chasse aurait donné. Elle ne passera à l\'achat que si sa mesure en direct devient positive sur au moins ' + esc(seuil.n) + ' chasses.</p>';
  }

  /* ── la bibliothèque ── */
  async function chargerBiblio() {
    if (S.biblioCharge) return;
    S.biblioCharge = true;
    try { S.biblio = await lire('bibliotheque'); } catch (e) { S.biblioCharge = false; }
    majBiblio();
  }
  function majBiblio() {
    const z = $('#bibliotheque-corps'); if (!z) return;
    z.innerHTML = vueBiblio();
    const n = S.biblio ? S.biblio.principes.length : 0;
    $('#bibliotheque-meta').textContent = n ? n + ' principes · ' + S.biblio.principes.filter((p) => p.code).length + ' appliqués en code' : '';
  }
  function vueBiblio() {
    const b = S.biblio;
    if (!b) return '<div class="vide">Chargement de la bibliothèque…</div>';
    const dom = S.biblioDomaine || b.domaines[0].id;
    const eq = S.d.equipe;
    const onglets = '<div class="onglets-biblio" role="tablist">' + b.domaines.map((d) => '<button role="tab" data-domaine="' + esc(d.id) + '" class="' + (d.id === dom ? 'actif' : '') + '" aria-selected="' + (d.id === dom) + '">' + esc(d.nom) + '<small>' + b.principes.filter((p) => p.d === d.id).length + '</small></button>').join('') + '</div>';
    const liste = b.principes.filter((p) => p.d === dom).map((p) => '<article class="principe' + (S.biblioVu === p.id ? ' vu' : '') + '" id="pr-' + esc(p.id) + '"><div class="pr-tete"><b class="mono">' + esc(p.id) + '</b><h4>' + esc(p.titre) + '</h4><span class="pastille ' + (p.code ? 'cobalt' : '') + '">' + (p.code ? 'Appliqué en code' : 'Lu par l\'IA') + '</span></div><p>' + esc(p.idee) + '</p><p class="pr-regle"><span>Règle</span>' + esc(p.regle) + '</p><div class="pr-pied"><span>' + esc((p.qui || []).map((k) => (eq[k] || {}).prenom || k).join(', ')) + '</span><span class="pr-sources">' + p.sources.map((s) => s.lien ? '<a href="' + esc(s.lien) + '" target="_blank" rel="noopener noreferrer">' + esc(s.ref) + '</a>' : esc(s.ref)).join(' · ') + '</span></div></article>').join('');
    return onglets + '<div class="principes">' + liste + '</div>';
  }

  /* ── les graphiques (canvas, nets sur tous les écrans) ── */
  function toile(el) {
    const c = el.querySelector('canvas') || el;
    const w = c.clientWidth || el.clientWidth, h = c.clientHeight || el.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    return { g, w, h, c };
  }
  const COUL = { encre: '#0A0F1A', doux: '#697284', pale: '#9AA2B1', trait: 'rgba(10,15,26,.075)', trait2: 'rgba(10,15,26,.14)', cobalt: '#1F4DFF', hausse: '#0BB37A', hausseF: '#078C5F', baisse: '#D9363E' };
  function echelle(min, max, n) {
    const brut = (max - min) / Math.max(1, n), p = Math.pow(10, Math.floor(Math.log10(brut || 1))), m = brut / p;
    const pas = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
    const out = []; for (let v = Math.ceil(min / pas) * pas; v <= max + 1e-9; v += pas) out.push(v);
    return out;
  }
  function ema(c, n) { const k = 2 / (n + 1); let e = null; return c.map((x, i) => { e = e == null ? x : x * k + e * (1 - k); return i >= n - 1 ? e : null; }); }
  function dessinerPrix() {
    const el = $('#graphe-prix'); if (!el) return;
    const { g, w, h } = toile(el);
    const b = S.bougies.slice(-96);
    const info = $('#prix-info');
    if (b.length < 2) { g.fillStyle = COUL.pale; g.font = '500 11px Geist Mono'; g.fillText('Lecture des bougies…', 12, 40); return; }
    const pos = S.d.positions.find((p) => p.paire === S.focus);
    const D = 62, B = 20, Hh = 30;
    let lo = Math.min(...b.map((x) => x.l)), hi = Math.max(...b.map((x) => x.h));
    if (pos) { lo = Math.min(lo, pos.stop); hi = Math.max(hi, Math.min(pos.cible, hi * 1.06)); }
    const m = (hi - lo) * 0.06; lo -= m; hi += m;
    const X = (i) => 6 + (i + 0.5) * (w - D - 6) / b.length, Y = (v) => Hh + (hi - v) / (hi - lo) * (h - Hh - B);
    g.font = '500 10px Geist Mono'; g.textBaseline = 'middle';
    echelle(lo, hi, 5).forEach((v) => { const y = Math.round(Y(v)) + 0.5; g.strokeStyle = COUL.trait; g.beginPath(); g.moveTo(0, y); g.lineTo(w - D, y); g.stroke(); g.fillStyle = COUL.pale; g.fillText(px(v), w - D + 6, y); });
    // des repères à minuit (la date) et à midi (l'heure), à l'heure de la Guadeloupe ; seulement les dates s'il manque de place
    const pas = (w - D) / (b.length / 12) < 52 ? 24 : 12;
    b.forEach((x0, i) => {
      const hl = Number(new Date(x0.t).toLocaleString('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }));
      if (hl % pas) return;
      const x = X(i); if (x < 24 || x > w - D - 24) return;
      g.fillStyle = COUL.pale; g.textAlign = 'center';
      g.fillText(hl === 0 ? new Date(x0.t).toLocaleDateString('fr-FR', { timeZone: TZ, day: 'numeric', month: 'short' }) : heure(x0.t), x, h - 9);
    });
    g.textAlign = 'left';
    const lw = Math.max(1, (w - D) / b.length * 0.62);
    b.forEach((x, i) => {
      const hausse = x.c >= x.o, c = hausse ? COUL.hausse : COUL.baisse, cx = X(i);
      g.strokeStyle = c; g.beginPath(); g.moveTo(Math.round(cx) + 0.5, Y(x.h)); g.lineTo(Math.round(cx) + 0.5, Y(x.l)); g.stroke();
      const y1 = Y(Math.max(x.o, x.c)), y2 = Y(Math.min(x.o, x.c));
      g.fillStyle = c; g.fillRect(cx - lw / 2, y1, lw, Math.max(1, y2 - y1));
    });
    const cl = b.map((x) => x.c);
    [[ema(cl, 21), COUL.cobalt], [ema(cl, 55), '#9AA2B1']].forEach(([s, c]) => { g.strokeStyle = c; g.lineWidth = 1.2; g.beginPath(); let k = 0; s.forEach((v, i) => { if (v == null) return; if (k++) g.lineTo(X(i), Y(v)); else g.moveTo(X(i), Y(v)); }); g.stroke(); });
    g.lineWidth = 1;
    const ligne = (v, c, txt, pointille) => { const y = Math.round(Y(v)) + 0.5; g.setLineDash(pointille ? [4, 3] : []); g.strokeStyle = c; g.beginPath(); g.moveTo(0, y); g.lineTo(w - D, y); g.stroke(); g.setLineDash([]); g.fillStyle = c; g.fillRect(w - D, y - 8, D, 16); g.fillStyle = '#fff'; g.fillText(txt, w - D + 5, y); };
    if (pos) { ligne(pos.entree, COUL.encre, px(pos.entree), true); ligne(pos.stop, COUL.baisse, px(pos.stop), true); if (pos.cible < hi) ligne(pos.cible, COUL.hausseF, px(pos.cible), true); }
    const der = b[b.length - 1];
    ligne(S.cours[S.focus] || der.c, COUL.encre, px(S.cours[S.focus] || der.c), false);
    const v24 = S.jour[S.focus];
    info.innerHTML = '<span><b>' + esc(nom(S.focus)) + '/EUR</b> · 1 h</span><span class="legende" style="--c:' + COUL.cobalt + '"><i></i>moy. 21 h</span><span class="legende" style="--c:#9AA2B1"><i></i>moy. 55 h</span>' + (v24 ? '<span class="' + cls(v24) + '">' + pct(v24) + ' sur 24 h</span>' : '') + (pos ? '<span>entrée, stop, objectif en pointillés</span>' : '');
  }
  function dessinerCourbe() {
    const el = $('#graphe-courbe'); if (!el) return;
    const { g, w, h } = toile(el);
    const pts = S.courbe.slice();
    const r = S.d.resume;
    if (r) pts.push([Date.now(), r.capital, null, null, S.d.ombre ? S.d.ombre.capital : null]);
    const ombre = pts.filter((p) => p[4] != null);
    const info = $('#courbe-info');
    if (pts.length < 2) { g.fillStyle = COUL.pale; g.font = '500 11px Geist Mono'; g.fillText('La courbe se dessine à chaque passage.', 12, 40); info.innerHTML = ''; return; }
    const mise = r ? r.mise : pts[0][1];
    const D = 56, B = 20, Hh = 30;
    let lo = Math.min(mise, ...pts.map((p) => p[1]), ...ombre.map((p) => p[4])), hi = Math.max(mise, ...pts.map((p) => p[1]), ...ombre.map((p) => p[4]));
    const m = Math.max((hi - lo) * 0.12, hi * 0.004); lo -= m; hi += m;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const X = (t) => 4 + (t - t0) / Math.max(1, t1 - t0) * (w - D - 8), Y = (v) => Hh + (hi - v) / (hi - lo) * (h - Hh - B);
    g.font = '500 10px Geist Mono'; g.textBaseline = 'middle';
    echelle(lo, hi, 4).forEach((v) => { const y = Math.round(Y(v)) + 0.5; g.strokeStyle = COUL.trait; g.beginPath(); g.moveTo(0, y); g.lineTo(w - D, y); g.stroke(); g.fillStyle = COUL.pale; g.fillText(nb(v, 2), w - D + 6, y); });
    const ym = Math.round(Y(mise)) + 0.5;
    g.setLineDash([3, 3]); g.strokeStyle = COUL.encre; g.globalAlpha = 0.5; g.beginPath(); g.moveTo(0, ym); g.lineTo(w - D, ym); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
    const grad = g.createLinearGradient(0, Hh, 0, h - B); grad.addColorStop(0, 'rgba(31,77,255,.16)'); grad.addColorStop(1, 'rgba(31,77,255,0)');
    g.beginPath(); pts.forEach((p, i) => { const x = X(p[0]), y = Y(p[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.lineTo(X(t1), h - B); g.lineTo(X(t0), h - B); g.closePath(); g.fillStyle = grad; g.fill();
    if (ombre.length > 1) { g.beginPath(); ombre.forEach((p, i) => { const x = X(p[0]), y = Y(p[4]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.setLineDash([4, 3]); g.strokeStyle = COUL.pale; g.lineWidth = 1.2; g.stroke(); g.setLineDash([]); g.lineWidth = 1; }
    g.beginPath(); pts.forEach((p, i) => { const x = X(p[0]), y = Y(p[1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.strokeStyle = COUL.cobalt; g.lineWidth = 1.6; g.stroke(); g.lineWidth = 1;
    const der = pts[pts.length - 1];
    g.beginPath(); g.arc(X(der[0]), Y(der[1]), 3.2, 0, Math.PI * 2); g.fillStyle = COUL.cobalt; g.fill();
    g.fillStyle = COUL.pale; g.textAlign = 'left'; g.fillText(jourHeure(t0), 4, h - 9); g.textAlign = 'right'; g.fillText('maintenant', w - D - 4, h - 9); g.textAlign = 'left';
    info.innerHTML = '<span class="legende" style="--c:' + COUL.cobalt + '"><i></i>capital</span>' + (ombre.length > 1 ? '<span class="legende tirets" style="--c:' + COUL.pale + '"><i></i>sans IA</span>' : '') + '<span class="legende" style="--c:' + COUL.encre + '"><i style="opacity:.5"></i>mise</span>' + (r ? '<span><b class="' + cls(r.capital - mise) + '">' + eurS(r.capital - mise) + '</b> par rapport à la mise</span>' : '');
  }
  function dessinerEtincelle() {
    const el = $('#etincelle'); if (!el) return;
    const { g, w, h } = toile(el);
    const pts = S.courbe.filter((p) => p[0] > Date.now() - 7 * 86400000);
    if (S.d.resume) pts.push([Date.now(), S.d.resume.capital]);
    if (pts.length < 2) { g.strokeStyle = COUL.trait2; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); return; }
    let lo = Math.min(...pts.map((p) => p[1])), hi = Math.max(...pts.map((p) => p[1])) || 1;
    const marge = Math.max(0, hi * 0.01 - (hi - lo)) / 2; lo -= marge; hi += marge;
    const t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    const X = (t) => (t - t0) / Math.max(1, t1 - t0) * (w - 4) + 2, Y = (v) => 4 + (hi - v) / Math.max(1e-9, hi - lo) * (h - 8);
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); const ecart = pts[pts.length - 1][1] / pts[0][1] - 1;
    g.strokeStyle = ecart > 0.001 ? COUL.hausseF : ecart < -0.001 ? COUL.baisse : COUL.doux; g.lineWidth = 1.4; g.stroke();
  }
  function dessinerBanc() {
    const el = $('#graphe-banc'); const b = (S.vueBanc === 'sprint' ? ((S.d.banc || {}).sprint || {}) : (S.d.banc || {})).courbe; if (!el || !b || b.length < 2) return;
    const { g, w, h } = toile(el);
    const vals = b.flatMap((p) => [p[1], p[2]]).filter((x) => x != null);
    let lo = Math.min(...vals), hi = Math.max(...vals); const m = (hi - lo) * 0.08; lo -= m; hi += m;
    const X = (i) => 2 + i / (b.length - 1) * (w - 4), Y = (v) => 4 + (hi - v) / (hi - lo) * (h - 8);
    const y100 = Math.round(Y(100)) + 0.5; g.strokeStyle = COUL.trait2; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(0, y100); g.lineTo(w, y100); g.stroke(); g.setLineDash([]);
    [[2, '#9AA2B1'], [1, COUL.cobalt]].forEach(([k, c]) => { g.beginPath(); let n = 0; b.forEach((p, i) => { if (p[k] == null) return; if (n++) g.lineTo(X(i), Y(p[k])); else g.moveTo(X(i), Y(p[k])); }); g.strokeStyle = c; g.lineWidth = k === 1 ? 1.6 : 1.2; g.stroke(); });
    g.font = '500 10px Geist Mono'; g.fillStyle = COUL.cobalt; g.fillText('machine', 6, 12); g.fillStyle = COUL.pale; g.fillText('bitcoin', 66, 12);
  }
  function dessinerTout() { dessinerPrix(); dessinerCourbe(); dessinerEtincelle(); dessinerBanc(); }

  /* ── le direct : les cours de Binance ── */
  async function chargerCours() {
    const paires = S.d.salle.paires;
    try {
      const r = await fetch(DONNEES + '/api/v3/ticker/24hr?type=MINI&symbols=' + encodeURIComponent(JSON.stringify(paires)));
      const d = await r.json();
      (Array.isArray(d) ? d : []).forEach((x) => { S.cours[x.symbol] = +x.lastPrice; S.jour[x.symbol] = +x.openPrice > 0 ? +x.lastPrice / +x.openPrice - 1 : 0; });
    } catch (e) {
      const c = (S.d.battement || {}).carnet || {};
      Object.keys(c).forEach((p) => { S.cours[p] = (c[p].bid + c[p].ask) / 2; });
    }
    majCours();
  }
  async function chargerBougies() {
    const p = S.focus;
    try {
      const r = await fetch(DONNEES + '/api/v3/klines?interval=1h&limit=150&symbol=' + encodeURIComponent(p));
      const d = await r.json();
      if (p !== S.focus) return;
      S.bougies = (Array.isArray(d) ? d : []).map((x) => ({ t: x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4] }));
    } catch (e) { S.bougies = []; }
    dessinerPrix();
  }
  async function chargerCourbe() {
    try { const r = await lire('courbe', { jours: S.vueCourbe }); S.courbe = r.points || []; } catch (e) { S.courbe = []; }
    dessinerCourbe(); dessinerEtincelle();
  }
  function majCours() {
    Object.keys(S.cours).forEach((p) => {
      $$('[data-px="' + p + '"]').forEach((el) => { const v = px(S.cours[p]); if (el.textContent !== v) { const avant = parseFloat(el.dataset.v || '0'); el.textContent = v; el.dataset.v = S.cours[p]; if (el.classList.contains('px') && avant) { el.classList.remove('flash-h', 'flash-b'); void el.offsetWidth; el.classList.add(S.cours[p] >= avant ? 'flash-h' : 'flash-b'); } } });
      $$('[data-var="' + p + '"]').forEach((el) => { const v = S.jour[p]; if (v != null) { el.textContent = pct(v); el.className = 'var ' + cls(v); } });
    });
  }
  // le flux public de Binance : les cours de toutes les paires (chaque seconde) et la bougie en cours de la paire regardée
  function ouvrirFlux() {
    fermerFlux();
    try {
      const flux = S.d.salle.paires.map((p) => p.toLowerCase() + '@miniTicker').concat([S.focus.toLowerCase() + '@kline_1h']);
      const ws = new WebSocket(FLUX + flux.join('/'));
      S.ws = ws;
      let dessin = 0;
      ws.onmessage = (ev) => {
        let m = null; try { m = JSON.parse(ev.data); } catch (e) { return; }
        const d = m && m.data; if (!d) return;
        if (d.e === '24hrMiniTicker') { S.cours[d.s] = +d.c; S.jour[d.s] = +d.o > 0 ? +d.c / +d.o - 1 : 0; }
        else if (d.e === 'kline' && d.s === S.focus) {
          const k = d.k, bg = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c };
          const der = S.bougies[S.bougies.length - 1];
          if (der && der.t === bg.t) S.bougies[S.bougies.length - 1] = bg; else if (!der || bg.t > der.t) S.bougies.push(bg);
          S.cours[d.s] = bg.c;
        }
        const t = performance.now();
        if (t - dessin > 900) { dessin = t; majCours(); dessinerPrix(); }
      };
      ws.onclose = () => { if (S.ws === ws) S.ws = null; };
    } catch (e) { /* le flux public n'est pas joignable : les cours viennent des passages */ }
  }
  function fermerFlux() { if (S.ws) { try { S.ws.close(); } catch (e) { /* rien */ } S.ws = null; } }
  function demarrerDirect() {
    arreterDirect();
    chargerCours(); chargerBougies(); chargerCourbe();
    ouvrirFlux();
    S.minuteur = setInterval(tic, 1000);
    S.passage = setInterval(passage, 60000);
    setTimeout(passage, 1500);
  }
  function arreterDirect() {
    fermerFlux();
    if (S.minuteur) clearInterval(S.minuteur);
    if (S.passage) clearInterval(S.passage);
    S.minuteur = null; S.passage = null;
  }
  function tic() {
    const h = $('#horloge'); if (!h) return;
    const n = new Date();
    h.textContent = n.toLocaleTimeString('fr-FR', { timeZone: TZ });
    const bat = S.d && S.d.battement;
    const dp = $('#dernier-passage');
    if (dp) dp.textContent = bat && bat.le ? 'passage ' + depuis(bat.le) : 'premier passage…';
  }
  async function passage() {
    if (document.hidden || S.envoi || !S.d) return;
    try {
      const r = await agir('passage');
      if (r.salle) { const avant = S.d.positions.length; S.d = r.salle; majSalle(false); if (r.passe) { if (avant !== S.d.positions.length) chargerBougies(); chargerCourbe(); } }
    } catch (e) { /* le cron passe toutes les 5 minutes de toute façon */ }
  }

  /* ── les réglages ── */
  function vueTiroir() {
    const d = S.d, s = d.salle, P = s.profils, cle = d.reel || {}, reel = s.mode === 'reel';
    const pil = !!(d.pilote && d.pilote.actif);
    const carte = (k) => '<label class="profil"><input type="radio" name="profil" value="' + k + '"' + (k === s.profil ? ' checked' : '') + '><b>' + esc(P[k].nom) + '</b><span>' + nb(P[k].risque * 100, 0) + ' % par position · régimes : ' + esc(P[k].regimes.join(', ')) + ' · arrêt à −' + nb(P[k].dd_arret * 100, 0) + ' %</span></label>';
    const toutes = S.info.paires || s.paires;
    let blocReel = '';
    if (!cle.branchee) {
      // la tour fabrique la paire Ed25519 : Binance ne reçoit que la clé publique (« auto-générée »), la seule sorte de clé
      // qu'il laisse trader sans liste d'adresses IP ; la clé privée reste chiffrée dans la tour
      const att = cle.attente;
      blocReel = '<div class="encadre"><p>Pour passer en réel, la tour a besoin d\'une clé API de ton compte Binance qui peut <b>lire</b> et <b>trader au comptant</b>, et rien d\'autre. Une clé qui peut retirer de l\'argent est refusée.</p><p>La tour fabrique elle-même la paire de clés : Binance ne reçoit que la clé publique, la clé privée reste chiffrée ici et ne sort jamais.</p>' +
        (!att ? '<div class="ligne-actions"><button class="btn noir" data-action="cle_generer">Générer la clé de la tour</button></div>' :
          '<ol class="etapes"><li>Copie la clé publique de la tour :<textarea class="cle-publique" readonly rows="3" spellcheck="false">' + esc(att.publique) + '</textarea><button class="btn" data-action="copier_cle">Copier la clé publique</button></li>' +
          '<li>Sur binance.com : ton profil, « Gestion des API », puis « Créer une API ».</li><li>Choisis « Self-generated » (auto-générée), colle la clé publique, nomme-la « La Tour » et valide avec ton code.</li>' +
          '<li>« Modifier les restrictions » : coche « Activer le trading au comptant et sur marge ». Laisse « Activer les retraits » décoché. Enregistre.</li><li>Copie la « Clé API » que Binance affiche et colle-la ici.</li></ol>' +
          '<form class="section" data-form="cle"><label class="champ"><span>Clé API donnée par Binance</span><input name="cle" autocomplete="off" spellcheck="false"></label><div class="ligne-actions"><button class="btn noir" type="submit">Vérifier et brancher</button><button class="btn fantome" type="button" data-action="cle_generer">Refaire une paire</button></div></form>') + '</div>';
    } else {
      const p = cle.permissions || {};
      blocReel = '<div class="encadre ok"><p>Clé Binance branchée (se termine par <b class="mono">' + esc(cle.fin || '????') + '</b>) : lecture ' + (p.lecture ? 'oui' : 'non') + ', trading au comptant ' + (p.comptant ? 'oui' : 'non') + ', retraits <b>' + (p.retrait ? 'OUI (refusée)' : 'interdits') + '</b>.' + (cle.solde_eur != null ? ' ' + eur(cle.solde_eur) + ' libres sur le compte au dernier relevé.' : '') + '</p>' +
        (reel ? '<div class="ligne-actions"><button class="btn" data-action="mode_simulation">Revenir en simulation</button></div>' :
          '<form class="section" data-form="reel"><label class="champ"><span>Argent confié à la machine (en euros, sur ton compte Binance)</span><input name="capital" inputmode="decimal" value="10"></label><label class="case"><input type="checkbox" name="compris"> J\'ai compris : en réel, la machine passe de vrais ordres, et cet argent peut se perdre. Les disjoncteurs limitent la perte, ils ne l\'empêchent pas.</label><div class="ligne-actions"><button class="btn noir" type="submit">Passer en réel</button></div></form>') +
        (!reel ? '<div class="ligne-actions"><button class="btn fantome" data-action="cle_supprimer">Retirer la clé</button></div>' : '') + '</div>';
    }
    return '<div class="voile" data-action="fermer_tiroir"></div><aside class="tiroir" role="dialog" aria-label="Réglages"><div class="tiroir-tete"><h2>Réglages de la salle</h2><button class="btn fantome" data-action="fermer_tiroir" aria-label="Fermer">' + ICO.fermer + '</button></div><div class="tiroir-corps">' +
      '<form class="section" data-form="reglages"><h3>Le profil de risque</h3><div class="profils" style="grid-template-columns:1fr">' + ['prudent', 'equilibre', 'offensif', 'audacieux'].map(carte).join('') + '</div>' +
      '<h3 style="margin-top:6px">La pilote automatique</h3><label class="case"><input type="checkbox" name="pilote"' + (pil ? ' checked' : '') + ' data-bascule="manuel"> <span><b>Apolline règle tout</b> : les paires, le rythme, les voies qui jouent, le stratège IA et la mise. Elle apprend de chaque trade de son témoin et ne dépasse jamais ton profil.</span></label>' +
      '<div class="manuel"' + (pil ? ' hidden' : '') + '>' +
      '<h3 style="margin-top:6px">Le rythme</h3><div class="profils" style="grid-template-columns:1fr">' + Object.keys(d.rythmes || {}).map((k) => '<label class="profil"><input type="radio" name="rythme" value="' + esc(k) + '"' + (k === s.rythme ? ' checked' : '') + '><b>' + esc(d.rythmes[k].nom) + '</b><span>' + esc(d.rythmes[k].texte) + ' Calcul : ≈ ' + eur(d.rythmes[k].infra_usd / ((d.ia && d.ia.eurusd) || 1.1)) + ' par mois.</span></label>').join('') + '</div>' +
      '<h3 style="margin-top:6px">Le sprint</h3><label class="case"><input type="checkbox" name="sprint"' + (s.sprint ? ' checked' : '') + '> <span>Les poussées de 5 minutes de Zélie, gardées 2 heures au plus, refusées quand les frais pèsent trop.</span></label>' +
      '<h3 style="margin-top:6px">Le stratège IA</h3><label class="case"><input type="checkbox" name="ia"' + (d.ia && d.ia.actif ? ' checked' : '') + '> <span>Claude juge chaque achat proposé et fait le point chaque heure, avec la bibliothèque et la veille. Une copie de la salle sans IA mesure ce qu\'il rapporte.</span></label>' +
      '<div class="profils" style="grid-template-columns:1fr 1fr">' + Object.keys(S.info.modeles || { haiku: 'Claude Haiku 5.5' }).map((k) => { const rp = ((d.ia && d.ia.reperes) || S.info.reperes_ia || {})[k] || {}; return '<label class="profil"><input type="radio" name="ia_modele" value="' + esc(k) + '"' + (k === ((d.ia && d.ia.modele) || 'haiku') ? ' checked' : '') + '><b>' + esc(S.info.modeles[k]) + '</b><span>≈ ' + eur(rp.demande || 0) + ' par mois</span></label>'; }).join('') + '</div>' +
      '<label class="champ"><span>Budget du stratège (euros par mois)</span><input name="ia_budget" inputmode="decimal" value="' + esc(String((d.ia && d.ia.budget_eur) || 3).replace('.', ',')) + '"><small>Au budget atteint, la salle repasse en calcul seul jusqu\'au mois suivant.</small></label>' +
      '<h3 style="margin-top:6px">Les paires</h3><div class="puces">' + toutes.map((p) => '<label class="puce' + ((d.paires_volatiles || []).indexOf(p) >= 0 ? ' volatile' : '') + '"' + ((d.paires_volatiles || []).indexOf(p) >= 0 ? ' title="Volatile : carnet en euros mince"' : '') + '><input type="checkbox" name="paires" value="' + esc(p) + '"' + (s.paires.indexOf(p) >= 0 ? ' checked' : '') + (p === 'BTCEUR' ? ' disabled' : '') + '>' + esc(nom(p)) + '</label>').join('') + '</div><p>Bitcoin reste toujours : il mène le marché et donne le régime.</p></div><div class="ligne-actions"><button class="btn noir" type="submit">Enregistrer</button></div></form>' +
      '<form class="section" data-form="apport"><h3>Ajouter de l\'argent</h3><p>Un apport travaille avec le reste et compte dans la mise (il n\'est pas pris pour un gain).' + (reel ? ' En réel, dépose d\'abord les euros sur Binance.' : '') + '</p><div class="ligne-actions"><input class="mono" name="montant" inputmode="decimal" placeholder="10" style="height:32px;width:110px;padding:0 10px;border:1px solid var(--trait-2);border-radius:4px"><button class="btn" type="submit">Ajouter</button></div></form>' +
      '<form class="section" data-form="banc"><h3>Le banc d\'essai</h3><p>La machine rejouée heure par heure sur l\'historique de Binance, avec les frais.</p><div class="ligne-actions"><select name="jours" style="height:32px;border:1px solid var(--trait-2);border-radius:4px;padding:0 8px">' + [30, 60, 90, 120].map((j) => '<option value="' + j + '"' + (j === 90 ? ' selected' : '') + '>' + j + ' jours</option>').join('') + '</select><button class="btn" type="submit">Lancer</button></div></form>' +
      '<div class="section"><h3>Le mode réel</h3>' + blocReel + '</div>' +
      (d.protections && d.protections.arret ? '<div class="section"><h3>Le disjoncteur</h3><div class="encadre danger"><p>Coupé le ' + esc(jourHeure(d.protections.arret.le)) + ' : ' + esc(d.protections.arret.raison) + '. Tout a été vendu. Le réarmer remet le plus haut au capital du moment.</p><div class="ligne-actions"><button class="btn noir" data-action="rearmer">Réarmer</button></div></div></div>' : '') +
      (!reel ? '<div class="section"><h3>Remettre à zéro</h3><p>La simulation repart du capital de ton choix. La Mémoire garde ce qu\'elle a appris.</p><div class="ligne-actions"><button class="btn rouge" data-action="reinitialiser">Remettre la simulation à zéro</button></div></div>' : '') +
      '<div class="section"><h3>Le compte</h3><div class="ligne-actions"><button class="btn fantome" data-action="deconnexion">Se déconnecter</button></div></div>' +
      '</div></aside>';
  }
  function ouvrirTiroir() { fermerTiroir(); const z = document.createElement('div'); z.id = 'tiroir'; z.innerHTML = vueTiroir(); document.body.appendChild(z); S.tiroir = true; }
  function fermerTiroir() { const z = $('#tiroir'); if (z) z.remove(); S.tiroir = false; }

  /* ── les actions ── */
  async function faire(op, corps, msg) {
    if (S.envoi) return null;
    S.envoi = true;
    try { const r = await agir(op, corps); if (r.salle) { S.d = r.salle; majSalle(false); } if (msg) toast(msg); return r; } catch (e) { toast(e.message, 'ko'); return null; } finally { S.envoi = false; }
  }
  document.addEventListener('click', async (e) => {
    const f = e.target.closest('[data-focus]');
    if (f) { S.focus = f.dataset.focus; S.bougies = []; majSalle(false); chargerBougies(); ouvrirFlux(); return; }
    const dm = e.target.closest('[data-domaine]');
    if (dm) { S.biblioDomaine = dm.dataset.domaine; S.biblioVu = null; majBiblio(); return; }
    const pr = e.target.closest('[data-principe]');
    if (pr && S.biblio) { const x = S.biblio.principes.find((q) => q.id === pr.dataset.principe); if (x) { S.biblioDomaine = x.d; S.biblioVu = x.id; majBiblio(); const el = $('#pr-' + x.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } return; }
    const vb = e.target.closest('[data-vue-banc]');
    if (vb) { S.vueBanc = vb.dataset.vueBanc; $('#banc-corps').innerHTML = vueBanc(); dessinerBanc(); return; }
    const j = e.target.closest('#choix-courbe [data-jours]');
    if (j) { S.vueCourbe = Number(j.dataset.jours); $$('#choix-courbe button').forEach((b) => b.classList.toggle('actif', b === j)); chargerCourbe(); return; }
    const b = e.target.closest('[data-action]');
    if (!b) return;
    const a = b.dataset.action;
    if (a === 'reglages') return ouvrirTiroir();
    if (a === 'fermer_tiroir') return fermerTiroir();
    if (a === 'deconnexion') { await agir('deconnexion').catch(() => null); S.etat = { connecte: false }; S.d = null; fermerTiroir(); rendre(); return; }
    if (a === 'pause') return faire('pause', {}, 'La machine est en pause. Les positions ouvertes restent gérées.');
    if (a === 'reprendre') return faire('reprendre', {}, 'La machine reprend.');
    if (a === 'tout_vendre') {
      const n = S.d.positions.length;
      const ok = await confirmer('Tout vendre maintenant ?', (n ? n + ' position' + (n > 1 ? 's' : '') + ' vendue' + (n > 1 ? 's' : '') + ' au prix du marché' + (S.d.salle.mode === 'reel' ? ' sur Binance' : '') + ', ' : 'Aucune position ouverte. ') + 'puis la machine se met en pause.', 'Tout vendre', true);
      if (ok) { const r = await faire('tout_vendre', {}); if (r) toast(r.vendues ? r.vendues + ' position' + (r.vendues > 1 ? 's' : '') + ' vendue' + (r.vendues > 1 ? 's' : '') + '. La machine est en pause.' : 'La machine est en pause.'); }
      return;
    }
    if (a === 'banc') { S.banc = true; majSalle(false); await faire('banc', { jours: 90 }, 'Banc d\'essai terminé.'); S.banc = false; majSalle(false); return; }
    if (a === 'banc_sprint') { S.banc = true; S.vueBanc = 'sprint'; majSalle(false); await faire('banc', { voie: 'sprint', jours: 30 }, 'Banc du sprint terminé.'); S.banc = false; majSalle(false); return; }
    if (a === 'banc_sprint_voir') { S.vueBanc = 'sprint'; majSalle(false); const z = $('#banc'); if (z) z.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    if (a === 'ia_on') return faire('reglages', { ia: true }, 'Stratège branché : il fera le point à la prochaine heure terminée.');
    if (a === 'pilote_on') return faire('reglages', { pilote: true }, 'Apolline reprend les commandes.');
    if (a === 'sprint_on') return faire('reglages', { sprint: true }, 'Sprint branché.');
    if (a === 'sprint_off') return faire('reglages', { sprint: false }, 'Sprint débranché.');
    if (a === 'rearmer') { if (await confirmer('Réarmer le disjoncteur ?', 'La machine repart, et le plus haut redevient le capital du moment.', 'Réarmer')) { await faire('rearmer', {}, 'Disjoncteur réarmé.'); fermerTiroir(); } return; }
    if (a === 'reinitialiser') {
      const v = await demander('Remettre la simulation à zéro', 'Le capital de départ de la nouvelle simulation, en euros. La Mémoire garde ce qu\'elle a appris.', String(S.d.salle.capital_depart || 10), 'Remettre à zéro');
      if (v == null) return;
      await faire('reinitialiser', { capital: Number(String(v).replace(',', '.')) }, 'Simulation remise à zéro.'); fermerTiroir(); chargerCourbe(); return;
    }
    if (a === 'cle_generer') { if (await faire('cle_generer', {}, 'La paire est prête : copie la clé publique.')) ouvrirTiroir(); return; }
    if (a === 'copier_cle') {
      const t = document.querySelector('.cle-publique');
      try { await navigator.clipboard.writeText(t.value); toast('Clé publique copiée.'); } catch (x) { t.focus(); t.select(); toast('Sélectionnée : copie-la avec Ctrl+C (ou Cmd+C).'); }
      return;
    }
    if (a === 'cle_supprimer') { if (await confirmer('Retirer la clé Binance ?', 'La tour l\'efface. Tu pourras en brancher une autre.', 'Retirer', true)) { await faire('cle_binance_supprimer', {}, 'Clé retirée.'); ouvrirTiroir(); } return; }
    if (a === 'mode_simulation') { if (await confirmer('Revenir en simulation ?', 'Plus aucun ordre ne partira sur Binance. Les positions réelles doivent être vendues avant.', 'Revenir en simulation')) { await faire('mode', { mode: 'simulation' }, 'Retour en simulation.'); fermerTiroir(); chargerCourbe(); } return; }
  });

  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const k = f.dataset.form, err = $('.erreur', f);
    const v = (n) => (f.elements[n] ? f.elements[n].value : '');
    if (k === 'connexion') {
      const b = $('button[type="submit"]', f); b.disabled = true;
      try { await agir('connexion', { identifiant: v('identifiant'), mdp: v('mdp') }); await demarrer(); } catch (x) { if (err) { err.hidden = false; err.textContent = x.message; } } finally { b.disabled = false; }
      return;
    }
    if (k === 'creer') {
      const b = $('button[type="submit"]', f); b.disabled = true; b.textContent = 'Ouverture et premier passage…';
      try { const pil = !!(f.elements.pilote && f.elements.pilote.checked); const r = await agir('creer', pil ? { capital: Number(v('capital').replace(',', '.')), profil: (f.querySelector('input[name="profil"]:checked') || {}).value, pilote: true } : { capital: Number(v('capital').replace(',', '.')), profil: (f.querySelector('input[name="profil"]:checked') || {}).value, pilote: false, ia: !!(f.elements.ia && f.elements.ia.checked), sprint: f.elements.sprint && f.elements.sprint.checked ? true : undefined, rythme: v('rythme') || undefined }); S.d = r.salle; S.focus = choisirFocus(); rendre(); toast('La salle est ouverte. Céleste a pris sa première décision.'); } catch (x) { if (err) { err.hidden = false; err.textContent = x.message; } b.disabled = false; b.textContent = 'Ouvrir la salle en simulation'; }
      return;
    }
    if (k === 'reglages') { const p = $$('input[name="paires"]:checked', f).map((x) => x.value); if (p.indexOf('BTCEUR') < 0) p.unshift('BTCEUR'); const coche = (n) => !!(f.elements[n] && f.elements[n].checked); const radio = (n) => (f.querySelector('input[name="' + n + '"]:checked') || {}).value; const pil = coche('pilote'); await faire('reglages', pil ? { profil: radio('profil'), pilote: true } : { profil: radio('profil'), pilote: false, paires: p, rythme: radio('rythme'), sprint: coche('sprint'), ia: coche('ia'), ia_modele: radio('ia_modele'), ia_budget: v('ia_budget') }, pil ? 'Réglages enregistrés : Apolline règle le reste.' : 'Réglages enregistrés.'); fermerTiroir(); demarrerDirect(); return; }
    if (k === 'apport') { await faire('apport', { montant: Number(v('montant').replace(',', '.')) }, 'Apport ajouté.'); fermerTiroir(); return; }
    if (k === 'banc') { fermerTiroir(); S.banc = true; majSalle(false); await faire('banc', { jours: Number(v('jours')) }, 'Banc d\'essai terminé.'); S.banc = false; majSalle(false); return; }
    if (k === 'cle') { const r = await faire('cle_binance', { cle: v('cle') }, 'Clé vérifiée et branchée : retraits interdits.'); if (r) ouvrirTiroir(); return; }
    if (k === 'reel') {
      const compris = f.elements.compris && f.elements.compris.checked;
      const cap = Number(v('capital').replace(',', '.'));
      if (!compris) { toast('Coche d\'abord que tu as compris.', 'ko'); return; }
      if (!(await confirmer('Passer en réel avec ' + eur(cap) + ' ?', 'La machine passera de vrais ordres sur ton compte Binance, avec ce montant et ce qu\'il gagnera. Tu peux tout vendre et revenir en simulation à tout moment.', 'Passer en réel', true))) return;
      const r = await faire('mode', { mode: 'reel', capital: cap, compris: true }, 'La salle est en réel.');
      if (r) { fermerTiroir(); chargerCourbe(); }
    }
  });
  // choisir l'audace coche le sprint (branché d'office en Audacieux)
  document.addEventListener('change', (e) => {
    const r = e.target.closest('input[name="profil"]');
    if (r && r.value === 'audacieux' && r.checked) { const f = r.closest('form'); const sp = f && f.elements.sprint; if (sp) sp.checked = true; }
    // la pilote cochée cache les réglages à la main (ils sont à elle), décochée les montre
    const b = e.target.closest('input[data-bascule]');
    if (b) { const f = b.closest('form'); const z = f && f.querySelector('.' + b.dataset.bascule); if (z) z.hidden = b.checked; }
  });
  window.addEventListener('resize', () => { if (S.d) dessinerTout(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.d) passage(); });
  demarrer();
})();
