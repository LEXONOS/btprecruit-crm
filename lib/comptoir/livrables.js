// Le dossier de la marque : tout ce que l'équipe a produit pour une boutique, en un document lisible et imprimable
// (Imprimer, Enregistrer en PDF). Synthèse de la directrice, économie calculée, fournisseurs, marché et niches,
// concurrence (avec la carte de positionnement), voix du client, plateforme, nom, charte, logos, photos, SEO, Google
// Ads, Meta et TikTok, plan à 30 jours, et toutes les sources citées.
'use strict';
const DA = require('./directions');
const { nettoie } = require('../util');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const t = (s) => esc(nettoie(s));
const EUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? 'n.c.' : EUR.format(Number(x)).replace(/\u202f/g, '\u00a0'));
const arr = (x) => (Array.isArray(x) ? x : []);
const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const liste = (xs) => (arr(xs).length ? '<ul>' + arr(xs).map((x) => '<li>' + t(x) + '</li>').join('') + '</ul>' : '');
const puces = (n) => '<span class="puces">' + [1, 2, 3, 4, 5].map((k) => '<i class="' + (k <= n ? 'on' : '') + '"></i>').join('') + '</span>';
const lienSrc = (s) => '<a href="' + esc(s.url) + '" rel="noopener" target="_blank">' + t(s.titre || s.url.replace(/^https:\/\/(www\.)?/, '').slice(0, 60)) + '</a>';

function section(id, num, titre, qui, corps) {
  if (!corps) return '';
  return '<section id="' + id + '"><header><span class="num">' + String(num).padStart(2, '0') + '</span><div><h2>' + t(titre) + '</h2>' + (qui ? '<p class="qui">' + t(qui) + '</p>' : '') + '</div></header>' + corps + '</section>';
}
function tableau(entetes, lignes) {
  if (!lignes.length) return '';
  return '<div class="tab"><table><thead><tr>' + entetes.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + lignes.map((l) => '<tr>' + l.map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
}
function carte(c) {
  const ps = arr(c.positions).filter((p) => p.x != null);
  if (!ps.length) return '';
  const X = (v) => 40 + (Number(v) || 0) * 52, Y = (v) => 560 - 40 - (Number(v) || 0) * 48;
  const pts = ps.map((p) => '<circle cx="' + X(p.x) + '" cy="' + Y(p.y) + '" r="7" fill="#94a3b8"/><text x="' + (X(p.x) + 11) + '" y="' + (Y(p.y) + 4) + '" font-size="13" fill="#334155">' + esc(p.nom) + '</text>').join('');
  const n = c.nous || {};
  return '<figure class="carte"><svg viewBox="0 0 600 560" role="img" aria-label="Carte de positionnement"><rect x="40" y="40" width="520" height="480" fill="none" stroke="#cbd5e1"/>' +
    '<line x1="300" y1="40" x2="300" y2="520" stroke="#e2e8f0"/><line x1="40" y1="280" x2="560" y2="280" stroke="#e2e8f0"/>' +
    '<text x="300" y="548" text-anchor="middle" font-size="13" fill="#64748b">Prix : ' + (c.prix_min != null ? esc(eur(c.prix_min)) : 'bas') + ' à ' + (c.prix_max != null ? esc(eur(c.prix_max)) : 'haut') + '</text>' +
    '<text x="16" y="280" font-size="13" fill="#64748b" transform="rotate(-90 16 280)" text-anchor="middle">' + esc((c.axe || {}).bas || '') + ' → ' + esc((c.axe || {}).haut || '') + '</text>' + pts +
    '<circle cx="' + X(n.x) + '" cy="' + Y(n.y) + '" r="10" fill="var(--accent)"/><text x="' + (X(n.x) + 14) + '" y="' + (Y(n.y) + 5) + '" font-size="14" font-weight="700" fill="var(--accent)">Nous</text></svg>' +
    (n.lecture ? '<figcaption>' + t(n.lecture) + '</figcaption>' : '') + '</figure>';
}

// ctx : { liens: { chemin: url signée }, urlPolice(f) }
function rendre(b, ctx) {
  ctx = ctx || {};
  const d = b.dossier || {}, m = b.marque || {}, o = b.offre || {}, f = b.produit || {}, da = b.da || {};
  const p = da.palette || DA.palette({ direction: da.direction });
  const pol = DA.polices(da);
  const ff = pol.map((x) => '@font-face{font-family:"' + x.famille + '";src:url(' + (ctx.urlPolice ? ctx.urlPolice(x.fichier) : '') + ') format("woff2");font-weight:' + x.poids + '}').join('');
  const famT = (pol[0] || {}).famille || 'Georgia';
  const lien = (c) => (ctx.liens || {})[c] || '';
  let n = 0;
  const s = [];
  const nom = m.nom || b.nom || 'La marque';

  // 1. la synthèse
  const r = obj(d.rapport), eco = o.economie;
  const synth = (r.resume ? '<p class="lead">' + t(r.resume) + '</p>' : '') +
    '<div class="kpi"><div><small>Prix</small><b>' + eur(o.prix) + '</b></div><div><small>Marge avant pub</small><b>' + (eco ? eur(eco.unite.marge) : 'n.c.') + '</b></div><div><small>ROAS de rentabilité</small><b>' + (eco && eco.unite.roas_seuil ? String(eco.unite.roas_seuil).replace('.', ',') : 'n.c.') + '</b></div><div><small>Score SEO</small><b>' + (obj(d.audit).score != null ? d.audit.score + '/100' : 'n.c.') + '</b></div><div><small>Relecture</small><b>' + ((b.controle || {}).note != null ? String(b.controle.note).replace('.', ',') + '/10' : 'n.c.') + '</b></div></div>' +
    (arr(r.decisions).length ? '<h3>Les décisions</h3><ul>' + r.decisions.map((x) => '<li><b>' + t(x.decision) + '</b> (' + (x.qui === 'louis' ? 'Louis' : 'l\'équipe') + ') : ' + t(x.pourquoi) + '</li>').join('') + '</ul>' : '') +
    (arr(r.risques).length ? '<h3>Les risques</h3>' + tableau(['Risque', 'Impact', 'Parade'], r.risques.map((x) => [t(x.risque), puces(x.impact), t(x.parade)])) : '');
  s.push(section('synthese', ++n, 'La synthèse', 'Margaux, directrice générale', synth));

  // 2. l'économie (calculée par la tour)
  if (eco) {
    const u = eco.unite, cr = u.cout_rendu;
    let h = '<p>Chaque chiffre est calculé par la tour à partir du coût fournisseur retenu par Sami, avec des hypothèses visibles.</p>' +
      tableau(['Ligne', 'Montant'], [['Prix de vente TTC', eur(u.prix)], ['TVA sur la vente', eur(u.tva_vente)], ['Produit', eur(cr.achat)], ['Port vers le client', eur(cr.port)], ['Droit de douane (hors UE)', eur(cr.droit)], ['TVA d\'import non récupérable', eur(cr.tva_import)], ['Frais de paiement (Stripe)', eur(u.paiement)], ['Emballage', eur(u.emballage)], ['<b>Marge avant publicité</b>', '<b>' + eur(u.marge) + '</b> (' + String(u.taux_marge).replace('.', ',') + ' %)'], ['<b>Coût par vente maximum</b>', '<b>' + eur(u.cpa_max) + '</b>'], ['<b>ROAS de rentabilité</b>', '<b>' + (u.roas_seuil ? String(u.roas_seuil).replace('.', ',') : 'n.c.') + '</b>']]) +
      '<h3>Trois scénarios de publicité (' + eur(eco.hypotheses.budget_jour) + ' par jour)</h3>' + tableau(['Scénario', 'Coût par clic', 'Conversion', 'Coût par vente', 'Ventes par jour', 'Bénéfice par vente', 'Bénéfice par jour'], eco.scenarios.map((x) => [t(x.nom), eur(x.cpc), String(x.conversion).replace('.', ',') + ' %', eur(x.cpa), String(x.ventes_jour).replace('.', ','), eur(x.benefice_vente), eur(x.benefice_jour)])) +
      (eco.prix_rentable_moyen ? '<p class="note">Prix rentable au scénario moyen : <b>' + eur(eco.prix_rentable_moyen) + '</b>. Verdict : <b>' + t({ rentable: 'rentable', serre: 'serré', difficile: 'difficile', perte: 'perte' }[eco.verdict] || eco.verdict) + '</b>.</p>' : '');
    const g = arr(obj(d.offre).grille);
    if (g.length) h += '<h3>La grille de prix</h3>' + tableau(['Prix', 'Marge', 'Coût par vente max.', 'ROAS de rentabilité', 'Bénéfice (scénario moyen)'], g.map((x) => [eur(x.prix), eur(x.marge), eur(x.cpa_max), x.roas_seuil ? String(x.roas_seuil).replace('.', ',') : 'n.c.', eur(x.benefice_scenario_moyen)]));
    s.push(section('economie', ++n, 'L\'économie de la boutique', 'Ava et les calculs de la tour', h));
  }

  // 3. les fournisseurs
  const fo = obj(d.fournisseurs);
  if (arr(fo.offres).length) {
    s.push(section('fournisseurs', ++n, 'Le comparatif fournisseurs', 'Sami, acheteur' + (fo.cj && fo.cj.offres ? ' (prix CJ réels par API)' : ''),
      tableau(['Fournisseur', 'Entrepôt', 'Produit', 'Port', 'Coût rendu en France', 'Délai', 'Note'], fo.offres.map((x, k) => [(k === fo.choisi ? '<b>Retenu</b> ' : '') + '<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + t(x.fournisseur) + '</a>' + (x.verifie ? ' <span class="tag">API</span>' : ''), t(x.entrepot), eur(x.prix_unitaire), x.port_estime ? eur(x.cout_rendu.port) + ' (estimé)' : eur(x.port_fr), '<b>' + eur(x.cout_rendu.total) + '</b>', x.delai_min ? x.delai_min + ' à ' + x.delai_max + ' j' : 'n.c.', x.note != null ? String(x.note).replace('.', ',') + '/5' : 'n.c.'])) +
      (fo.recommandation ? '<p>' + t(fo.recommandation) + '</p>' : '') + (arr(fo.negociation).length ? '<h3>À demander au fournisseur</h3>' + liste(fo.negociation) : '') + (arr(fo.qualite).length ? '<h3>À vérifier à réception</h3>' + liste(fo.qualite) : '') + (fo.echantillon ? '<p class="note">' + t(fo.echantillon) + '</p>' : '') +
      '<p class="note">Taux de change : 1 $ = ' + String(obj(fo.taux).usd || '').replace('.', ',') + ' € (' + t(obj(fo.taux).source || 'secours') + '). Les prix relevés sur les pages sont à revérifier au moment de commander.</p>'));
  }

  // 4. le marché et les niches
  const ma = obj(d.marche);
  if (ma.synthese) {
    s.push(section('marche', ++n, 'Le marché et la niche', 'Camille, études de marché',
      '<p class="lead">' + t(ma.synthese) + '</p>' + (arr(ma.chiffres).length ? '<div class="chiffres">' + ma.chiffres.map((x) => '<div><b>' + t(x.valeur) + '</b><span>' + t(x.libelle) + (x.estimation ? ' (estimation)' : '') + '</span></div>').join('') + '</div>' : '') +
      '<p>Demande <b>' + t(obj(ma.demande).niveau) + '</b>, tendance <b>' + t(obj(ma.demande).tendance) + '</b>. ' + t(obj(ma.demande).saisonnalite || '') + '</p>' +
      '<h3>Les niches</h3>' + tableau(['Niche', 'Client', 'Taille', 'Concurrence', 'Prix accepté', 'Canal', 'Score'], arr(ma.niches).map((x) => [(x.nom === ma.niche_recommandee ? '<b>' + t(x.nom) + '</b> (retenue)' : t(x.nom)), t(x.client), t(x.taille), puces(x.concurrence), x.prix_accepte && x.prix_accepte.min ? eur(x.prix_accepte.min) + ' à ' + eur(x.prix_accepte.max) : 'n.c.', t(x.canal), x.score + '/10'])) +
      (ma.raison_niche ? '<p>' + t(ma.raison_niche) + '</p>' : '') + (arr(ma.canaux).length ? '<h3>Les canaux</h3>' + tableau(['Canal', 'Pertinence', 'Pourquoi'], ma.canaux.map((x) => [t(x.canal), puces(x.pertinence), t(x.pourquoi)])) : '') +
      '<div class="deux"><div><h3>Opportunités</h3>' + liste(ma.opportunites) + '</div><div><h3>Risques</h3>' + liste(ma.risques) + '</div></div>' +
      '<p class="note">Verdict : <b>' + String(obj(ma.verdict).note).replace('.', ',') + '/10</b>, ' + (obj(ma.verdict).go ? 'on y va' : 'prudence') + '. ' + t(obj(ma.verdict).raison) + '</p>'));
  }

  // 5. la concurrence
  const co = obj(d.concurrents), an = obj(d.analyse);
  if (arr(co.liste).length || an.angle_differenciant) {
    s.push(section('concurrence', ++n, 'La concurrence', 'Victor, veille concurrentielle',
      tableau(['Concurrent', 'Type', 'Prix vu', 'Note', 'Livraison', 'Retours'], arr(co.liste).map((x) => ['<a href="' + esc(x.url) + '" target="_blank" rel="noopener">' + t(x.nom) + '</a>', t(x.type), x.prix != null ? eur(x.prix) : 'n.c.', x.note ? String(x.note).replace('.', ',') + (x.avis ? ' (' + x.avis + ' avis)' : '') : 'n.c.', t(x.livraison || ''), t(x.retours || '')])) +
      carte(obj(an.carte)) + (an.angle_differenciant ? '<p class="lead">Notre angle : ' + t(an.angle_differenciant) + '</p>' : '') +
      tableau(['Concurrent', 'Promesse', 'Forces', 'Faiblesses'], arr(an.tableau).map((x) => [t(x.nom), t(x.promesse), arr(x.forces).map(t).join('<br>'), arr(x.faiblesses).map(t).join('<br>')])) +
      '<div class="deux"><div><h3>Les failles du marché</h3>' + liste(an.failles) + '</div><div><h3>À reprendre, à éviter</h3>' + liste(arr(an.a_reprendre).map((x) => 'À reprendre : ' + x).concat(arr(an.a_eviter).map((x) => 'À éviter : ' + x))) + '</div></div>' +
      (obj(an.prix_conseille).min ? '<p class="note">Prix conseillé : ' + eur(an.prix_conseille.min) + ' à ' + eur(an.prix_conseille.max) + '. ' + t(an.prix_conseille.raison) + '</p>' : '')));
  }

  // 6. la voix du client
  const v = obj(d.voix_client);
  if (arr(v.personas).length) {
    s.push(section('clients', ++n, 'La voix du client', 'Chloé, voix du client',
      '<div class="cartes">' + v.personas.map((x) => '<div class="carte-p"><h3>' + t(x.nom) + '</h3><p class="petit">' + t([x.age, x.situation].filter(Boolean).join(', ')) + '</p><p><b>Déclencheur :</b> ' + t(x.declencheur) + '</p><p><b>Frein :</b> ' + t(x.frein) + '</p>' + (x.ou ? '<p><b>Où la trouver :</b> ' + t(x.ou) + '</p>' : '') + (x.phrase_type ? '<blockquote>' + t(x.phrase_type) + '</blockquote>' : '') + '</div>').join('') + '</div>' +
      '<h3>Les douleurs</h3>' + tableau(['Douleur', 'Intensité'], arr(v.douleurs).map((x) => [t(x.texte), puces(x.intensite)])) +
      '<div class="deux"><div><h3>Les désirs</h3>' + liste(v.desirs) + '</div><div><h3>Ce qu\'ils reprochent aux produits existants</h3>' + liste(v.plaintes_concurrents) + '</div></div>' +
      (arr(v.objections).length ? '<h3>Les objections et nos réponses</h3>' + tableau(['Objection', 'Réponse'], v.objections.map((x) => [t(x.objection), t(x.reponse)])) : '') +
      (arr(v.vocabulaire).length ? '<h3>Leurs mots</h3><p class="mots">' + v.vocabulaire.map((x) => '<span>' + t(x) + '</span>').join('') + '</p>' : '') + (arr(v.questions).length ? '<h3>Leurs questions</h3>' + liste(v.questions) : '')));
  }

  // 7. la plateforme de marque
  const pl = obj(d.plateforme), po = obj(pl.positionnement);
  if (pl.promesse) {
    s.push(section('plateforme', ++n, 'La plateforme de marque', 'Léna, stratège de marque',
      '<div class="kpi kpi-texte"><div><small>Niche</small><b>' + t(obj(pl.niche).nom) + '</b></div><div><small>Ennemi</small><b>' + t(obj(pl.niche).ennemi) + '</b></div><div><small>Archétype</small><b>' + t(pl.archetype) + '</b></div></div>' +
      '<p class="lead">' + t(pl.promesse) + '</p><p><b>Mission :</b> ' + t(pl.mission) + (pl.vision ? '<br><b>Vision :</b> ' + t(pl.vision) : '') + '</p>' +
      '<p class="position">Pour <b>' + t(po.pour) + '</b> qui <b>' + t(po.qui) + '</b>, ' + t(nom) + ' est <b>' + t(po.categorie) + '</b> qui <b>' + t(po.benefice) + '</b>. Contrairement à ' + t(po.contrairement_a) + ', parce que ' + t(po.preuve) + '.</p>' +
      tableau(['Valeur', 'Ce que ça veut dire', 'Ce qu\'on ne fera jamais'], arr(pl.valeurs).map((x) => [t(x.nom), t(x.sens), t(x.jamais)])) +
      '<h3>Les trois messages</h3>' + tableau(['Message', 'Preuve'], arr(pl.piliers).map((x) => [t(x.titre), t(x.preuve)])) +
      '<p><b>Personnalité :</b> ' + arr(pl.personnalite).map(t).join(', ') + (arr(pl.pas_nous).length ? '. <b>Pas nous :</b> ' + pl.pas_nous.map(t).join(', ') : '') + '.</p>' + (pl.manifeste ? '<blockquote class="manifeste">' + t(pl.manifeste) + '</blockquote>' : '')));
  }

  // 8. le nom et la voix
  const na = obj(d.naming);
  if (arr(na.candidats).length) {
    s.push(section('nom', ++n, 'Le nom et la voix', 'Arthur, naming',
      '<p class="lead">' + t(nom) + (na.slogan ? ' : « ' + t(na.slogan) + ' »' : '') + '</p>' +
      tableau(['Nom', 'Type', 'Pourquoi', 'Domaines', 'Score'], na.candidats.map((x) => [(x.nom === na.retenu ? '<b>' + t(x.nom) + '</b>' : t(x.nom)) + (x.conflit ? ' <span class="tag rouge">marque proche</span>' : ''), t(x.type), t(x.raison), arr(x.domaines).map((dm) => t(dm.domaine) + (dm.libre === true ? ' libre' : dm.libre === false ? ' pris' : ' ?')).join('<br>') || 'n.c.', x.score + '/10'])) +
      '<div class="deux"><div><h3>On dit</h3>' + liste(obj(na.ton).on_dit) + '</div><div><h3>On ne dit pas</h3>' + liste(obj(na.ton).on_ne_dit_pas) + '</div></div>' +
      (obj(na.ton).description ? '<p>' + t(na.ton.description) + '</p>' : '') + (arr(obj(na.lexique).mots_marque).length ? '<p class="mots">' + na.lexique.mots_marque.map((x) => '<span>' + t(x) + '</span>').join('') + '</p>' : '') +
      (arr(na.conflits).length ? '<p class="note">Conflits vus : ' + na.conflits.map((x) => t(x.nom) + ' (' + t(x.constat) + ')').join(' ; ') + '. Vérification indicative : un dépôt à l\'INPI se fait avant d\'investir en publicité.</p>' : '')));
  }

  // 9. la charte
  const ch = obj(d.charte);
  if (ch.direction) {
    s.push(section('charte', ++n, 'La charte graphique', 'Salomé, direction artistique',
      '<div class="palette">' + arr(ch.palette).map((x) => '<div><i style="background:' + esc(x.hex) + '"></i><b>' + t(x.nom) + '</b><small>' + esc(x.hex) + ', ' + t(x.role) + '</small><span>' + t(x.usage) + '</span></div>').join('') + '</div>' +
      '<p>Direction <b>' + t(ch.nom_direction) + '</b>. ' + t(ch.raison) + '</p>' +
      '<div class="typos"><div><small>Titres</small><p style="font-family:\'' + esc(famT) + '\'">' + t(nom) + ', ' + t((b.contenu || {}).accroche || '') + '</p><span>' + t((DA.POLICES[obj(ch.typos).titres] || '')) + '</span></div><div><small>Texte</small><p>' + t((b.contenu || {}).description || '').slice(0, 220) + '</p><span>' + t((DA.POLICES[obj(ch.typos).texte] || '')) + '</span></div></div>' +
      '<h3>La direction photo</h3><p>' + t(obj(ch.photo).lumiere) + '</p>' + liste(arr(obj(ch.photo).decors).concat(arr(obj(ch.photo).cadrages))) +
      '<div class="deux"><div><h3>À faire</h3>' + liste(obj(ch.regles).faire) + '</div><div><h3>À ne pas faire</h3>' + liste(obj(ch.regles).ne_pas_faire) + '</div></div>'));
  }

  // 10. la marque : les trois pistes du studio sur leurs planches, avec le jugement de Salomé (ou, pour une boutique
  // d'avant le studio, ses logos)
  const lg = arr(obj(b.identite).logos), idt = obj(b.identite);
  if (lg.length && Number(idt.version) === 2) {
    s.push(section('logos', ++n, 'La marque', 'Clémence, identité visuelle ; Salomé, direction artistique',
      (idt.avis ? '<p class="lead">' + t(idt.avis) + '</p>' : '') +
      '<div class="pistes">' + lg.map((x, k) => {
        const f = obj(x.fichiers), choisi = k === Number(idt.choisi);
        return '<figure class="piste' + (choisi ? ' choisi' : '') + '">' + (f.planche_png ? '<img src="' + esc(lien(f.planche_png)) + '" alt="' + t('Planche de la piste ' + x.nom) + '">' : '') +
          '<figcaption><b>' + t(x.nom) + (x.note ? ', ' + x.note + '/10' : '') + (choisi ? (x.valide === true ? ' (sur la boutique)' : ' (retenue par Salomé)') : '') + '.</b> ' + t(x.idee) +
          (x.probleme && !/^aucun/i.test(x.probleme) ? ' À reprendre : ' + t(x.probleme) : '') + '</figcaption></figure>';
      }).join('') + '</div>'));
  } else if (lg.length) {
    s.push(section('logos', ++n, 'La marque', 'Clémence, design du logo',
      '<div class="logos">' + lg.map((x, k) => {
        // chaque piste montrée telle qu'elle servira : sur le fond de la boutique, sur l'autre fond, et en icône jusqu'à 16 px
        const f = obj(x.fichiers), choisi = k === Number(obj(b.identite).choisi), inverse = f.horizontal_inverse || f.mot_inverse;
        return '<div class="logo' + (choisi ? ' choisi' : '') + '"><div class="planche"><img src="' + esc(lien(f.horizontal || f.mot)) + '" alt="' + t('Logo ' + x.nom) + '"></div>' +
          (inverse ? '<div class="planche inverse"><img src="' + esc(lien(inverse)) + '" alt=""></div>' : '') +
          (f.monogramme ? '<div class="icones">' + [56, 32, 16].map((c) => '<img src="' + esc(lien(f.monogramme)) + '" width="' + c + '" height="' + c + '" alt="">').join('') + '<span>L\'icône du site et l\'avatar des réseaux, de 56 à 16 px</span></div>' : '') +
          '<h3>' + t(x.nom) + (choisi ? ' (choisi)' : '') + '</h3><p>' + t(x.idee) + '</p></div>';
      }).join('') + '</div>'));
  }

  // 11. le studio 3D : le vrai produit reconstruit depuis ses photos, contrôlé, rendu en studio
  const m3 = obj(b.modele3d);
  if (m3.etat) {
    const f = obj(m3.fichiers), v = obj(m3.verdict);
    const etat = { pret: 'Modèle fidèle, utilisé', rejete: 'Modèle écarté (pas assez fidèle)', impossible: 'Pas de 3D pour ce produit', erreur: 'Pas de 3D (erreur)' }[m3.etat] || 'En cours';
    s.push(section('studio3d', ++n, 'Le studio 3D', 'Élise, studio 3D (modèle reconstruit depuis les vraies photos, rendus Blender)',
      '<p class="lead">' + t(etat) + (v.note != null ? ' : ' + v.note + '/10' : '') + (v.resume ? '. ' + t(v.resume) : m3.raison ? '. ' + t(m3.raison) : m3.erreur ? '. ' + t(m3.erreur) : '') + '</p>' +
      (arr(v.ecarts).length ? '<h3>Les écarts relevés</h3>' + liste(v.ecarts) : '') +
      (arr(f.packs).length ? '<div class="photos">' + f.packs.map((ch) => '<figure><img src="' + esc(lien(ch)) + '" alt=""><figcaption>Packshot studio</figcaption></figure>').join('') + '</div>' : '') +
      (obj(f.controle).face ? '<h3>Les vues de contrôle</h3><div class="photos">' + ['face', 'droite', 'dos', 'gauche', '34'].filter((k) => f.controle[k]).map((k) => '<figure><img src="' + esc(lien(f.controle[k])) + '" alt=""><figcaption>' + t(k === '34' ? 'trois-quarts' : k) + '</figcaption></figure>').join('') + '</div>' : '')));
  }

  // 12. le SEO
  const mc = obj(d.mots_cles), au = obj(d.audit);
  if (mc.principal || au.checks) {
    s.push(section('seo', ++n, 'Le référencement', 'Sofia, Jeanne et Hugo',
      (mc.principal ? '<p class="lead">Mot-clé principal : « ' + t(mc.principal.mot_cle) + ' » (' + t(mc.principal.intention) + ', volume ' + t(mc.principal.volume) + ', difficulté ' + mc.principal.difficulte + '/5)</p>' + tableau(['Mot-clé secondaire', 'Intention', 'Volume', 'Difficulté'], arr(mc.secondaires).map((x) => [t(x.mot_cle), t(x.intention), t(x.volume), x.difficulte + '/5'])) : '') +
      (arr(mc.questions).length ? '<h3>Les questions des gens</h3>' + liste(mc.questions) : '') +
      (arr(b.guides).length ? '<h3>Les guides</h3>' + tableau(['Guide', 'Mot-clé', 'Mots'], b.guides.map((g) => [t(g.titre), t(g.mot_cle), String(g.mots)])) : '') +
      (au.checks ? '<h3>L\'audit : ' + au.score + '/100</h3>' + tableau(['Point', 'État', 'À faire'], au.checks.map((x) => [t(x.texte), x.ok ? '<span class="ok">ok</span>' : '<span class="ko">à corriger</span>', t(x.conseil || '')])) : '') +
      '<p class="note">Les volumes de recherche sont des ordres de grandeur (aucun outil payant de volumes n\'est encore branché).</p>'));
  }

  // 13. Google Ads
  const gg = obj(d.pub_google);
  if (arr(gg.groupes).length) {
    s.push(section('google', ++n, 'Google Ads', 'Max, Google Ads',
      '<p class="lead">' + t(gg.strategie) + '</p><div class="kpi"><div><small>Budget</small><b>' + eur(gg.budget_jour) + ' / jour</b></div><div><small>Coût par vente visé</small><b>' + eur(gg.cpa_cible) + '</b></div><div><small>Coût par vente max.</small><b>' + eur(gg.cpa_max) + '</b></div></div>' +
      gg.groupes.map((g) => '<h3>' + t(g.nom) + '</h3><p class="mots">' + g.mots_cles.map((k) => '<span>' + (k.correspondance === 'exacte' ? '[' + t(k.texte) + ']' : k.correspondance === 'expression' ? '"' + t(k.texte) + '"' : t(k.texte)) + '</span>').join('') + '</p>' +
        '<div class="annonce"><small>Annonce</small><p class="a-titre">' + g.titres.slice(0, 3).map(t).join(' | ') + '</p><p>' + t(g.descriptions[0] || '') + '</p></div><details><summary>Les ' + g.titres.length + ' titres et ' + g.descriptions.length + ' descriptions</summary>' + liste(g.titres.concat(g.descriptions)) + '</details>').join('') +
      (arr(gg.negatifs).length ? '<h3>Mots-clés négatifs</h3><p class="mots">' + gg.negatifs.map((x) => '<span>' + t(x) + '</span>').join('') + '</p>' : '') + (arr(gg.accroches).length ? '<h3>Accroches</h3>' + liste(gg.accroches) : '') +
      (obj(gg.shopping).titre_produit ? '<h3>Google Shopping</h3><p>Titre du produit : ' + t(gg.shopping.titre_produit) + '</p>' + liste(gg.shopping.conseils) : '') + (arr(gg.calendrier).length ? '<h3>Le calendrier</h3>' + tableau(['Quand', 'Action'], gg.calendrier.map((x) => [t(x.jour), t(x.action)])) : '')));
  }

  // 14. Meta et TikTok
  const so = obj(d.pub_social);
  if (arr(so.angles).length) {
    const rg = obj(so.regles);
    s.push(section('social', ++n, 'Meta et TikTok', 'Zoé, publicités sociales',
      '<p class="lead">' + t(so.strategie) + '</p><div class="regles"><p><b>Budget de test :</b> ' + eur(rg.budget_test_jour) + ' par jour</p><p><b>Couper :</b> ' + t(rg.couper) + '</p><p><b>Garder :</b> ' + t(rg.garder) + '</p><p><b>Monter :</b> ' + t(rg.monter) + '</p></div>' +
      so.angles.map((a, k) => '<div class="angle"><h3>' + (k + 1) + '. ' + t(a.nom) + ' <span class="tag">' + t(a.format) + '</span></h3><p class="accroche">« ' + t(a.accroche) + ' »</p>' + liste(a.script) + '<p><b>Texte :</b> ' + t(a.texte) + '<br><b>Titre :</b> ' + t(a.titre) + (a.cible ? '<br><b>Pour :</b> ' + t(a.cible) : '') + '</p></div>').join('') +
      (arr(so.audiences).length ? '<h3>Les audiences</h3>' + tableau(['Audience', 'Plateforme', 'Ciblage'], so.audiences.map((x) => [t(x.nom), t(x.plateforme), t(x.ciblage)])) : '') + (arr(so.tests).length ? '<h3>Le plan de tests</h3>' + liste(so.tests) : '') + (arr(so.createurs).length ? '<h3>Les créateurs UGC</h3>' + liste(so.createurs) : '')));
  }

  // 15. le plan à 30 jours
  if (arr(r.plan).length) s.push(section('plan', ++n, 'Le plan à 30 jours', 'Margaux, directrice générale', r.plan.map((x) => '<div class="semaine"><h3>Semaine ' + x.semaine + ' : ' + t(x.objectif) + '</h3>' + liste(x.actions) + '</div>').join('') + (arr(r.kpi).length ? '<h3>Ce qu\'on mesure</h3>' + tableau(['Indicateur', 'Cible', 'Quand'], r.kpi.map((x) => [t(x.nom), t(x.cible), t(x.frequence)])) : '')));

  // les sources
  const src = [].concat(...['fournisseurs', 'marche', 'concurrents', 'voix_client', 'naming', 'mots_cles'].map((k) => arr(obj(d[k]).sources)));
  const vus = new Set();
  const uniques = src.filter((x) => x && x.url && !vus.has(x.url) && vus.add(x.url));
  if (uniques.length) s.push(section('sources', ++n, 'Les sources', 'Tout ce que l\'équipe a lu', '<ol class="sources">' + uniques.map((x) => '<li>' + lienSrc(x) + '</li>').join('') + '</ol>'));

  const date = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
  const sommaire = s.map((x) => { const m2 = /<section id="([^"]+)"><header><span class="num">(\d+)<\/span><div><h2>([^<]+)<\/h2>/.exec(x); return m2 ? '<li><a href="#' + m2[1] + '">' + m2[3] + '</a></li>' : ''; }).join('');
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Dossier de ' + t(nom) + '</title><style>' + ff +
    ':root{--accent:' + p.accent_texte + ';--fond:' + p.fond + ';--encre:#14161a}*{box-sizing:border-box}body{margin:0;background:#f4f5f7;color:var(--encre);font:15px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}' +
    '.page{max-width:980px;margin:0 auto;padding:40px 28px 80px}.couv{background:var(--fond);border-radius:22px;padding:56px 44px;margin-bottom:28px;position:relative;overflow:hidden}.couv h1{font-family:"' + esc(famT) + '",Georgia,serif;font-size:clamp(40px,7vw,76px);line-height:1;margin:0 0 14px;color:' + p.encre + '}.couv p{margin:0;color:' + p.doux + ';font-size:18px}.couv .marqueur{position:absolute;right:-60px;top:-60px;width:260px;height:260px;border-radius:50%;background:' + p.accent + ';opacity:.16}' +
    '.couv img{height:54px;margin-bottom:26px}.sommaire{columns:2;gap:28px;background:#fff;border-radius:16px;padding:22px 28px;margin:0 0 28px}.sommaire li{margin:3px 0}.sommaire a{color:inherit;text-decoration:none}.sommaire a:hover{color:var(--accent)}' +
    'section{background:#fff;border-radius:18px;padding:30px 32px;margin:0 0 22px;break-inside:avoid-page}section>header{display:flex;gap:16px;align-items:baseline;margin-bottom:16px}.num{font:700 13px/1 ui-monospace,monospace;color:var(--accent)}h2{font-family:"' + esc(famT) + '",Georgia,serif;font-size:28px;line-height:1.1;margin:0}.qui{margin:4px 0 0;color:#6b7280;font-size:13px}' +
    'h3{font-size:15px;margin:22px 0 8px}.lead{font-size:18px;line-height:1.5}.note{color:#4b5563;font-size:13.5px;background:#f8fafc;border-radius:10px;padding:10px 14px}.tab{overflow-x:auto;margin:10px 0}table{border-collapse:collapse;width:100%;font-size:13.5px}th{text-align:left;font-weight:600;color:#6b7280;border-bottom:1px solid #e5e7eb;padding:8px 10px}td{border-bottom:1px solid #f1f5f9;padding:8px 10px;vertical-align:top}' +
    '.kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:14px 0}.kpi div{background:#f8fafc;border-radius:12px;padding:12px 14px}.kpi small{display:block;color:#6b7280;font-size:12px}.kpi b{font-size:22px}.kpi-texte b{font-size:15px}' +
    '.chiffres{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px;margin:14px 0}.chiffres div{border:1px solid #eef0f3;border-radius:12px;padding:12px}.chiffres b{display:block;font-size:20px;color:var(--accent)}.chiffres span{font-size:13px;color:#4b5563}' +
    '.puces i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#e5e7eb;margin-right:3px}.puces i.on{background:var(--accent)}.tag{display:inline-block;font-size:11px;background:#eef2ff;color:#3730a3;border-radius:6px;padding:1px 6px}.tag.rouge{background:#fee2e2;color:#991b1b}' +
    '.deux{display:grid;grid-template-columns:1fr 1fr;gap:22px}.cartes{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}.carte-p{border:1px solid #eef0f3;border-radius:14px;padding:16px}.carte-p h3{margin-top:0}.petit{color:#6b7280;font-size:13px}blockquote{margin:10px 0;border-left:3px solid var(--accent);padding:4px 14px;color:#374151;font-style:italic}' +
    '.mots{display:flex;flex-wrap:wrap;gap:6px}.mots span{background:#f1f5f9;border-radius:999px;padding:3px 10px;font-size:13px}.position{background:#f8fafc;border-radius:12px;padding:14px 16px}.manifeste{font-size:17px}' +
    '.palette{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.palette div{border:1px solid #eef0f3;border-radius:12px;overflow:hidden;font-size:13px}.palette i{display:block;height:64px}.palette b,.palette small,.palette span{display:block;padding:0 10px}.palette b{padding-top:8px}.palette span{color:#4b5563;padding-bottom:10px}' +
    '.typos{display:grid;grid-template-columns:1fr 1fr;gap:14px}.typos div{border:1px solid #eef0f3;border-radius:12px;padding:14px}.typos p{font-size:20px;line-height:1.3;margin:6px 0}.typos div:last-child p{font-size:14px}.typos span{color:#6b7280;font-size:12px}' +
    '.pistes{display:grid;gap:28px}.piste{margin:0;break-inside:avoid}.piste img{display:block;width:100%;height:auto;border:1px solid #e5e5e5;border-radius:10px}.piste figcaption{margin-top:10px;font-size:14px;line-height:1.5}.piste.choisi img{border-color:#15803d;box-shadow:0 0 0 3px #dcfce7}' +
    '.logos{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}.logo{border:1px solid #eef0f3;border-radius:14px;padding:12px}.logo.choisi{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent) inset}.planche{background:' + p.fond + ';border-radius:10px;height:120px;display:grid;place-items:center;margin-bottom:8px}.planche img{max-width:86%;max-height:70px}.planche.inverse{background:' + p.encre + '}.icones{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px;margin:2px 2px 12px}.icones span{flex-basis:100%;font-size:12px;color:#6b7280}' +
    '.photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px}.photos img{width:100%;border-radius:12px;display:block}.photos figcaption{font-size:12px;color:#6b7280;margin-top:4px}.carte svg{width:100%;max-width:600px;display:block;margin:12px auto}.carte figcaption{text-align:center;color:#4b5563;font-size:13.5px}' +
    '.annonce{border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px;margin:8px 0;font-size:14px}.annonce small{color:#15803d;font-weight:600}.a-titre{color:#1a0dab;font-size:17px;margin:4px 0}.angle{border-top:1px solid #f1f5f9;padding-top:10px}.accroche{font-size:17px;font-weight:600}.regles{background:#f8fafc;border-radius:12px;padding:10px 16px}.regles p{margin:6px 0}' +
    '.ok{color:#15803d;font-weight:600}.ko{color:#b45309;font-weight:600}.sources{font-size:13px;columns:2;gap:24px}.sources a{color:#1d4ed8;word-break:break-word}.barre{display:flex;justify-content:flex-end;gap:8px;margin-bottom:14px}.barre button{font:600 14px system-ui;border:0;border-radius:10px;padding:10px 16px;background:#111827;color:#fff;cursor:pointer}' +
    '@media (max-width:700px){.deux,.typos{grid-template-columns:1fr}.sommaire,.sources{columns:1}section{padding:22px 18px}}@media print{body{background:#fff}.barre{display:none}section,.sommaire{box-shadow:none;border:1px solid #eee}.page{padding:0}a{color:inherit}}</style></head><body><div class="page">' +
    '<div class="couv"><span class="marqueur"></span>' + (lg.length ? '<img src="' + esc(lien((lg[Number(obj(b.identite).choisi) || 0] || {}).fichiers ? (lg[Number(obj(b.identite).choisi) || 0].fichiers.horizontal || lg[Number(obj(b.identite).choisi) || 0].fichiers.mot) : '')) + '" alt="">' : '') + '<h1>' + t(nom) + '</h1><p>' + t(m.slogan || (b.contenu || {}).accroche || '') + '</p><p style="margin-top:18px;font-size:14px">Dossier de marque, ' + esc(date) + ' · ' + t(f.nom_generique || '') + '</p></div>' +
    (sommaire ? '<ol class="sommaire">' + sommaire + '</ol>' : '') + (s.join('') || '<section><p>L\'équipe n\'a encore rien rendu : le dossier se remplit à chaque mission.</p></section>') + '</div></body></html>';
}

// les fichiers du stockage dont le dossier a besoin (logos, rendus du studio 3D)
function chemins(b) {
  const out = [];
  (b.identite && b.identite.logos || []).forEach((x) => Object.values(x.fichiers || {}).forEach((c) => out.push(c)));
  const f = (b.modele3d || {}).fichiers || {};
  (f.packs || []).concat(Object.values(f.controle || {})).forEach((c) => out.push(c));
  return out;
}

module.exports = { rendre, chemins };
