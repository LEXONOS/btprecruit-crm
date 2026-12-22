// Ce que la répétition générale fait faire au navigateur (test/repetition.js) : Louis dans le Comptoir (chaque vue, chaque
// onglet d'une boutique, une maison, une commande et sa réclamation, l'export puis l'import), puis un client sur une
// boutique (le panier, Stripe simulé, la page merci). Chaque étape est indépendante : une étape qui casse est notée au
// journal et la suite continue.
'use strict';
const fs = require('fs');
const path = require('path');

module.exports = async function (o) {
  const { page, capture, attendre, journal, m } = o;
  const etape = async (nom, f) => { try { await f(); } catch (e) { journal.push('ÉTAPE « ' + nom + ' » : ' + String(e && e.message || e).split('\n')[0]); await capture('echec-' + nom).catch(() => {}); } };
  const aller = async (hash) => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForLoadState('networkidle'); await attendre(700); };
  const boutiques = m.db.tables.hq_boutiques || [];
  const lumo = boutiques.find((b) => b.slug === 'lumo');
  const louis = (m.db.tables.hq_createurs || []).find((c) => c.identifiant === 'louis') || {};
  const maison = boutiques.find((b) => b.genre === 'maison' && b.statut !== 'archivee' && b.createur_id === louis.id);
  // (le panneau de droite défile à l'intérieur : pour le capturer en entier, il s'allonge le temps de la capture)
  // (une fenêtre très haute, le temps de la capture : le panneau, qui défile à l'intérieur, se déplie en entier)
  const panneauEntier = async (nom) => {
    const haut = await page.evaluate(() => { const p = document.getElementById('panneau'); return p ? p.scrollHeight : 0; });
    await page.setViewportSize({ width: 1440, height: Math.min(12000, Math.max(900, haut + 700)) });
    await attendre(300);
    const el = await page.$('.edition');
    if (el) await el.screenshot({ path: require('path').join(m.sortie, 'panneau-' + nom + '.png') });
    await page.setViewportSize({ width: 1440, height: 900 });
  };

  await etape('accueil', async () => { await page.goto('https://tour.test/comptoir', { waitUntil: 'networkidle' }); await attendre(900); await capture('accueil'); });
  for (const v of ['sites', 'catalogue', 'radar', 'commandes', 'messages', 'pilotage', 'reglages']) {
    await etape(v, async () => { await aller('#/' + v); await capture(v); if (v === 'reglages' || v === 'pilotage') await capture(v + '-entier', { fullPage: true }); });
  }
  // une boutique : chaque onglet
  if (lumo) {
    await etape('boutique', async () => { await aller('#/b/' + lumo.id); await capture('lumo'); });
    const onglets = await page.$$eval('nav.onglets [role=tab]', (xs) => xs.map((x) => x.dataset.onglet)).catch(() => []);
    for (const id of onglets) {
      await etape('onglet-' + id, async () => {
        await page.click('nav.onglets [data-onglet="' + id + '"]');
        await attendre(700);
        await panneauEntier('lumo-' + id);
      });
    }
  }
  // une maison
  if (maison) {
    await etape('maison', async () => {
      await aller('#/b/' + maison.id);
      await capture('maison');
      const onglets = await page.$$eval('nav.onglets [role=tab]', (xs) => xs.map((x) => x.dataset.onglet)).catch(() => []);
      for (const id of onglets) { await page.click('nav.onglets [data-onglet="' + id + '"]'); await attendre(600); await panneauEntier('maison-' + id); }
    });
  }
  // les vidéos d'une maison écrites par Kenza (la maison des essais, archivée après eux) : les plans pris dans ses pièces
  const maisonVideos = boutiques.find((b) => b.genre === 'maison' && b.videos && b.videos.plan && b.videos.plan.maison && b.createur_id === louis.id);
  if (maisonVideos) {
    await etape('maison-videos', async () => {
      await aller('#/b/' + maisonVideos.id);
      if (await page.$('nav.onglets [data-onglet="videos"]')) { await page.click('nav.onglets [data-onglet="videos"]'); await attendre(800); await panneauEntier('maison-videos'); }
      else journal.push('maison-videos : pas d\'onglet Vidéos');
      if (await page.$('nav.onglets [data-onglet="reseaux"]')) { await page.click('nav.onglets [data-onglet="reseaux"]'); await attendre(800); await panneauEntier('maison-reseaux'); }
      else journal.push('maison-videos : pas d\'onglet Réseaux');
    });
  }
  // les commandes et leur tiroir (le paiement, le fournisseur, la réclamation, le remboursement) : une avec réclamation,
  // une payée chez CJ, une remboursée, une avec rétractation, si la base en a
  const tiroirEntier = async (nom) => {
    await page.evaluate(() => { const t = document.querySelector('.tiroir'); if (!t) return; t.style.position = 'absolute'; t.style.bottom = 'auto'; const c = t.querySelector('.tiroir-corps'); if (c) { c.style.overflow = 'visible'; c.style.flex = 'none'; } });
    const t = await page.$('.tiroir');
    if (t) await t.screenshot({ path: require('path').join(m.sortie, 'tiroir-' + nom + '.png') });
  };
  const cmds = (m.db.tables.hq_commandes || []).filter((x) => x.createur_id === louis.id);
  const choix = [['reclamation', cmds.find((x) => x.reclamation)], ['appro-cj', cmds.find((x) => (x.appro || {}).etat === 'payee' || (x.appro || {}).etat === 'expediee')], ['remboursee', cmds.find((x) => x.statut === 'remboursee' || (x.remboursements || []).length)], ['a-commander', cmds.find((x) => x.statut === 'payee' && !(x.appro || {}).etat)]];
  for (const [nom, c] of choix) {
    if (!c) { journal.push('tiroir « ' + nom + ' » : aucune commande de ce genre dans la base'); continue; }
    await etape('tiroir-' + nom, async () => {
      await aller('#/commandes');
      await page.click('tr[data-commande="' + c.id + '"]');
      await attendre(1000);
      await tiroirEntier(nom);
      await page.click('[data-action="fermer-tiroir"]').catch(() => {});
    });
  }
  const oui = async () => { await page.waitForSelector('.modale [data-r="oui"]', { timeout: 15000 }); await page.click('.modale [data-r="oui"]'); };
  // un échantillon : le prix, la commande chez CJ (gratuite), le paiement avec le solde CJ
  if (lumo) {
    await etape('echantillon', async () => {
      await aller('#/b/' + lumo.id);
      await page.click('nav.onglets [data-onglet="fournisseur"]');
      await attendre(600);
      const f = await page.$('form[data-form="echantillon"]');
      if (!f) throw new Error('pas de formulaire d\'échantillon');
      const options = await page.$$eval('form[data-form="echantillon"] select[name="vid"] option', (xs) => xs.map((x) => x.value).filter(Boolean));
      if (options[0]) await page.selectOption('form[data-form="echantillon"] select[name="vid"]', options[0]);
      // (le vendeur des tests n'a pas de téléphone : celui du livreur se saisit, comme Louis le ferait)
      const tel = await page.$('form[data-form="echantillon"] input[name="telephone"]');
      if (tel && !(await tel.inputValue())) await tel.fill('+33600000001');
      // (comme le vrai CJ : la Guadeloupe se livre depuis la Chine, pas depuis l'entrepôt allemand de la boutique)
      m.CJX.gpDepuisCn = true;
      await page.click('form[data-form="echantillon"] button[type="submit"]');
      await page.waitForSelector('.ech-devis, #toasts .ko, #toasts > *', { timeout: 20000 });
      const msg = await page.$eval('#toasts', (t) => t.innerText).catch(() => '');
      if (!(await page.$('.ech-devis'))) throw new Error('pas de devis : ' + msg);
      await panneauEntier('echantillon-devis');
      await page.click('[data-action="ech-commander"]');
      await oui();
      await page.waitForSelector('[data-action="ech-payer"]', { timeout: 30000 });
      await panneauEntier('echantillon-a-payer');
      await page.click('[data-action="ech-payer"]');
      await oui();
      await attendre(2500);
      await panneauEntier('echantillon-paye');
    });
  }
  // une réclamation, ouverte depuis une commande payée chez CJ qui n'en a pas encore
  const sansRec = cmds.find((x) => !x.reclamation && x.test !== true && !(((x.appro || {}).cj) || {}).bac_a_sable && ['payee', 'expediee', 'livree'].indexOf((x.appro || {}).etat) >= 0 && x.statut !== 'remboursee');
  if (sansRec) {
    await etape('reclamation', async () => {
      await aller('#/commandes');
      await page.click('tr[data-commande="' + sansRec.id + '"]');
      await attendre(900);
      await page.click('[data-action="rec-preparer"]');
      await page.waitForSelector('form[data-form="reclamation"]', { timeout: 20000 });
      await tiroirEntier('reclamation-formulaire');
      // (la raison est présélectionnée d'après le problème : on change de problème pour voir qu'elle suit)
      await page.selectOption('form[data-form="reclamation"] select[name="probleme"]', 'jamais');
      journal.push('réclamation : raison présélectionnée pour « jamais arrivé » = ' + await page.$eval('form[data-form="reclamation"] select[name="raison"]', (x) => x.options[x.selectedIndex].text));
      await page.selectOption('form[data-form="reclamation"] select[name="probleme"]', 'abime');
      await page.click('form[data-form="reclamation"] button[type="submit"]');
      await oui();
      await attendre(2500);
      await tiroirEntier('reclamation-envoyee');
      await page.click('[data-action="fermer-tiroir"]').catch(() => {});
    });
  } else journal.push('réclamation : aucune commande payée chez CJ sans réclamation');
  // une maison composée depuis un secteur (le catalogue CJ et Claude simulés), puis l'assortiment validé
  await etape('maison-nouvelle', async () => {
    m.CJX.maison = m.CJX.fichesMaison || null;
    await aller('#/nouvelle');
    await page.fill('form[data-form="maison"] input[name="secteur"]', 'poêles et cheminées au bioéthanol');
    // (seize pièces, direction « architecture » : les deux choix de la création)
    await page.$$eval('form[data-form="maison"] input[name="pieces"][value="16"], form[data-form="maison"] input[name="style"][value="architecture"]', (els) => els.forEach((e) => { e.checked = true; }));
    await page.locator('form[data-form="maison"]').scrollIntoViewIfNeeded().catch(() => {});
    await attendre(400);
    await capture('maison-formulaire');
    await page.click('form[data-form="maison"] button[type="submit"]');
    await page.waitForFunction(() => /^#\/b\/\d+/.test(location.hash), null, { timeout: 60000 });
    await attendre(1500);
    await capture('maison-creee');
    await page.waitForSelector('[data-action="maison-valider"]', { timeout: 120000 });
    await panneauEntier('maison-assortiment');
    await page.click('[data-action="maison-valider"]');
    await oui().catch(() => {});
    await attendre(4000);
    await capture('maison-validee');
    await attendre(30000);
    await capture('maison-30s');
    await panneauEntier('maison-produits');
    // (l'onglet « Pub et SEO » de la maison : les mots de Sofia par collection, le journal de Jeanne, les règles de Zoé, le domaine)
    if (await page.$('nav.onglets [data-onglet="pub"]')) { await page.click('nav.onglets [data-onglet="pub"]'); await attendre(800); await panneauEntier('maison-pub'); }
  });
  // l'export : le bouton du Comptoir fabrique le .zip dans la page
  let zip = null;
  if (lumo) {
    await etape('export', async () => {
      await aller('#/b/' + lumo.id);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.click('[data-action="exporter"]')]);
      zip = path.join(path.dirname(m.sortie || '/tmp'), 'export-' + Date.now() + '.zip');
      await dl.saveAs(zip);
      journal.push('export : ' + dl.suggestedFilename() + ', ' + fs.statSync(zip).size + ' octets');
      await capture('export');
    });
  }
  // l'import du .zip, depuis Nouvelle boutique
  if (zip) {
    await etape('import', async () => {
      await aller('#/nouvelle');
      await capture('nouvelle');
      const [fc] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15000 }), page.click('[data-action="import-choisir"]')]);
      await fc.setFiles(zip);
      await page.waitForSelector('.modale [data-r="oui"]', { timeout: 60000 });
      await capture('import-confirmer');
      await page.click('.modale [data-r="oui"]');
      await page.waitForSelector('.import-diff', { timeout: 180000 });
      await attendre(1200);
      await capture('import-rapport');
      const fermer = await page.$('.modale [data-r], .modale button');
      if (fermer) await fermer.click().catch(() => {});
      await attendre(1500);
      await capture('import-boutique');
    });
  }
  // un client : la boutique, le panier, Stripe (simulé), la page merci
  if (lumo) {
    await etape('client', async () => {
      await page.goto('https://comptoir-boutiques.vercel.app/b/lumo/', { waitUntil: 'networkidle' });
      await capture('boutique-accueil');
      await capture('boutique-entiere', { fullPage: true });
      const achat = await page.$('[data-ajouter], button.acheter, .achat button[type=submit], [data-action="ajouter"]');
      if (!achat) throw new Error('pas de bouton d\'achat trouvé');
      await achat.click();
      await attendre(900);
      await capture('boutique-panier');
      const payer = await page.$('[data-commander]');
      if (!payer) throw new Error('pas de bouton de paiement dans le panier');
      await Promise.all([page.waitForNavigation({ timeout: 30000 }).catch(() => null), payer.click()]);
      await attendre(600);
      await capture('stripe');
      await Promise.all([page.waitForNavigation({ timeout: 30000 }), page.click('button[type=submit]')]);
      await page.waitForLoadState('networkidle');
      await attendre(1500);
      await capture('merci', { fullPage: true });
    });
    // ce que Louis fera sur Moufli : faire regarder par Nils les photos jamais vues, délier puis relier la fiche du
    // fournisseur, reprendre les missions qui ont rendu un travail vide
    await etape('photos-a-relire', async () => {
      const im = (sha, o) => Object.assign({ sha, chemin: 'b/0/' + sha + '.jpg', largeur: 800, hauteur: 800, garde: true, role: 'produit', source: 'https://cf.cjdropshipping.com/' + sha + '.jpg' }, o);
      ['rp1', 'rp2', 'rp3', 'rv1'].forEach((x) => m.STOCK.set('b/0/' + x + '.jpg', Buffer.from('jpeg')));
      const [bp] = await m.db.insert('hq_boutiques', Object.assign({}, lumo, { id: undefined, slug: 'photos-repetition', nom: 'Photos', marque: Object.assign({}, lumo.marque || {}, { nom: 'Photos' }), statut: 'en_ligne',
        images: [im('rp1', { ordre: 0 }), im('rp2', { ordre: 1 }), im('rp3', { ordre: 2 }), im('rv1', { ordre: 3, role: 'ambiance', texte: true, qualite: 2, vu: true, alt: 'Avec texte' })] }));
      await page.goto('https://tour.test/comptoir#/b/' + bp.id, { waitUntil: 'networkidle' });
      await attendre(900);
      await page.click('nav.onglets [data-onglet="photos"]');
      await attendre(600);
      await panneauEntier('photos-a-relire');
      m.CLAUDE.photosTexte = ['rp2'];
      await page.click('[data-action="photos-relire"]');
      await oui();
      await attendre(2500);
      journal.push('photos : ' + (await page.$eval('#toasts', (t) => t.innerText).catch(() => '')).replace(/\s+/g, ' ').trim());
      await panneauEntier('photos-relues');
    });
    await etape('fournisseur-delier-relier', async () => {
      await page.goto('https://tour.test/comptoir#/b/' + lumo.id, { waitUntil: 'networkidle' });
      await attendre(900);
      await page.click('nav.onglets [data-onglet="fournisseur"]');
      await attendre(600);
      await page.click('[data-action="ap-delier"]');
      await oui();
      await attendre(1500);
      await panneauEntier('fournisseur-delie');
      const lier = await page.$('[data-action="ap-lier"]');
      if (!lier) throw new Error('pas de bouton « Relier cette fiche » après avoir délié');
      await lier.click();
      await attendre(2500);
      await panneauEntier('fournisseur-relie');
    });
    await etape('reprise', async () => {
      const K = require(path.join(__dirname, '..', 'lib', 'comptoir'));
      let br = (m.db.tables.hq_boutiques || []).find((b) => b.createur_id === louis.id && ['en_ligne', 'fabrication'].indexOf(b.statut) >= 0 && K.vides(b).length);
      if (!br) {
        // (comme Moufli : la stratégie de mots-clés et Google Ads « faites » mais vides ; une copie de Lumo en ligne)
        const d = Object.assign({}, lumo.dossier || {});
        d.mots_cles = { principal: { mot_cle: '' }, guides: [] }; d.pub_google = { groupes: [] };
        [br] = await m.db.insert('hq_boutiques', Object.assign({}, lumo, { id: undefined, slug: 'reprise-repetition', nom: 'Reprise', marque: Object.assign({}, lumo.marque || {}, { nom: 'Reprise' }), statut: 'en_ligne', dossier: d, guides: [] }));
        journal.push('reprise : boutique copiée de Lumo avec ' + K.vides(br).join(', ') + ' vides');
      }
      await page.goto('https://tour.test/comptoir#/b/' + br.id, { waitUntil: 'networkidle' });
      await attendre(900);
      await capture('reprise-bandeau');
      // (le prix est sur le bouton : le clic vaut accord, pas de seconde question)
      await page.click('[data-action="reprendre"]');
      await attendre(6000);
      await capture('reprise-apres');
      const b2 = (m.db.tables.hq_boutiques || []).find((b) => b.id === br.id);
      journal.push('reprise : ' + K.vides(br).join(', ') + ' → encore vides : ' + (K.vides(b2).join(', ') || 'aucune'));
    });
    // le 21 décembre (2) : les scènes qui vivent et le décor du moment, le concept d'Oscar, la recherche chez CJ, le
    // bureau des tendances
    await etape('films-decors', async () => {
      const fx = (sha, place, film, o) => Object.assign({ sha, chemin: 'b/0/' + sha + '.jpg', largeur: place === 'large' ? 1920 : 1600, hauteur: place === 'large' ? 1080 : 2000, garde: true, role: 'ambiance', genere: true, vu: true, ordre: place === 'large' ? 60 : -10,
        studio: Object.assign({ place, legende: sha, methode: 'scene' }, (o || {}).studio || {}), film }, (o || {}).x);
      ['fo1', 'fl1', 'no1'].forEach((x) => m.STOCK.set('b/0/' + x + '.jpg', Buffer.from('jpeg')));
      ['vfo1', 'vfl1'].forEach((x) => m.STOCK.set('b/0/films/' + x + '.mp4', Buffer.from('mp4')));
      const [bf] = await m.db.insert('hq_boutiques', Object.assign({}, lumo, { id: undefined, slug: 'films-repetition', nom: 'Films', marque: Object.assign({}, lumo.marque || {}, { nom: 'Films' }), statut: 'en_ligne',
        studio_photo: { etat: 'fait', gardees: 3, depense: 1.4, plans: {}, plan: { plans: [] } },
        dossier: Object.assign({}, lumo.dossier || {}, { saisons: { faites: { noel: { le: new Date().toISOString(), n: 5, cout: 1.6 } }, refus: { saint_valentin: { le: new Date().toISOString(), pourquoi: 'Personne n\'offre une lampe de lecture pour la Saint-Valentin.' } } } }),
        images: (lumo.images || []).filter((i) => !i.studio).concat([
          fx('fo1', 'ouverture', { etat: 'pret', note: 8, pourquoi: 'Le produit ne bouge pas, la lumière vit autour.', video: { chemin: 'b/0/films/vfo1.mp4', sha: 'vfo1', taille: 3 }, par: 'louis' }),
          fx('fl1', 'large', { etat: 'a_voir', pourquoi: 'L\'image du milieu du film ne se lit pas : regarde-le avant qu\'il parte sur la boutique.', video: { chemin: 'b/0/films/vfl1.mp4', sha: 'vfl1', taille: 3 }, par: 'auto' }),
          fx('no1', 'ouverture', null, { studio: { saison: 'noel' }, x: { ordre: -10.5 } })]) }));
      await page.goto('https://tour.test/comptoir#/b/' + bf.id, { waitUntil: 'networkidle' });
      await attendre(900);
      await page.click('nav.onglets [data-onglet="photos"]');
      await attendre(700);
      await panneauEntier('films-et-decors');
      await page.click('nav.onglets [data-onglet="marque"]').catch(() => null);
      await attendre(700);
      await panneauEntier('concept');
    });
    await etape('catalogue-cj', async () => {
      await page.goto('https://tour.test/comptoir#/catalogue', { waitUntil: 'networkidle' });
      await attendre(1500);
      await capture('catalogue-entier', { fullPage: true });
    });
    await etape('tendances', async () => {
      await page.goto('https://tour.test/comptoir#/radar', { waitUntil: 'networkidle' });
      await attendre(1500);
      await capture('tendances-entier', { fullPage: true });
    });
    await etape('mobile', async () => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('https://comptoir-boutiques.vercel.app/b/lumo/', { waitUntil: 'networkidle' });
      await capture('mobile-boutique');
      await page.goto('https://tour.test/comptoir#/b/' + lumo.id, { waitUntil: 'networkidle' });
      await attendre(900);
      await capture('mobile-comptoir');
      await page.setViewportSize({ width: 1440, height: 900 });
    });
  }
};
