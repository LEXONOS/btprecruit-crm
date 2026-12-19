// Les familles de produits qui demandent des règles à part dans les pubs. Une caméra embarquée (dashcam) se vend sur la
// preuve : c'est là que les pubs promettent trop (« prouve que tu n'es pas en tort », « ton assurance baisse »). En
// France, la vidéo est un élément du dossier : le constat amiable reste la pièce centrale, l'assureur (ou le juge)
// décide, et une réduction de prime n'a rien d'automatique. Et ses images montrent les autres : une plaque lisible
// ou un visage reconnaissable ne se publient pas sans flou (la CNIL tient la plaque pour une donnée personnelle).
// Sources relevées le 19 décembre 2026 : roole.fr (le constat reste central), luko.eu (pas de réduction systématique),
// cnil.fr (CNIL Direct, publier un véhicule sans flouter sa plaque), mondial.paris (flouter avant publication).
'use strict';

const FAMILLES = {
  dashcam: {
    nom: 'caméra embarquée',
    // (sur le nom du produit, de la fiche du fournisseur et de la boutique ; en français et en anglais)
    motif: /(dash ?cam|car ?dvr|dashboard cam|driving recorder|cam[ée]ra (embarqu[ée]e|de (voiture|bord|tableau de bord|recul et avant))|enregistreur de conduite|boîte noire (de |pour )?voiture)/i,
    electronique: true,
    mention: 'Une vidéo appuie ton constat ; c\'est ton assureur qui décide.',
    consigne: `Ce produit est une caméra embarquée (dashcam). Format « preuve » : ouvre de préférence sur une scène filmée PAR la caméra (la route, la nuit, un freinage, une manœuvre en stationnement), puis montre l'installation et l'usage, puis le bénéfice : garder une trace de ce qui s'est passé.
Règles de vérité propres à ce produit, non négociables : ne dis jamais que la vidéo prouve que tu n'es pas en tort ni qu'elle est une preuve irréfutable ; ne promets aucune baisse d'assurance, aucun remboursement, et ne dis pas que l'assureur doit accepter la vidéo ou payer : une vidéo est un élément de plus pour le constat, c'est l'assureur (ou le juge) qui décide. Ne pousse pas à filmer les autres pour les publier. La carte de fin portera la mention : « Une vidéo appuie ton constat ; c'est ton assureur qui décide. »`,
    interdits: [
      [/\b(prouve|prouver|prouvera|preuve que)\b[^.!?]{0,40}\b(innocen|tort|raison|pas (ta|de ta) faute|responsab)/i, 'promettre de prouver qu\'on n\'est pas en tort'],
      [/(preuve|vid[ée]o)[^.!?]{0,25}(irr[ée]futable|imparable|infaillible|garantie|incontestable)/i, 'parler de preuve irréfutable'],
      [/rembours/i, 'promettre un remboursement'],
      [/((baisse|r[ée]duction|r[ée]duit|r[ée]duire|moins ch[eè]re?|[ée]conomi)[^.!?]{0,30}(assurance|prime|malus|bonus|franchise))|((assurance|prime|franchise)[^.!?]{0,30}(baisse|moins ch[eè]re|r[ée]duite|offerte))/i, 'promettre une baisse d\'assurance'],
      [/(assureur|assurance)[^.!?]{0,25}(doit|oblig|accepte(ra)? (toujours|forc[ée]ment)|paie|paye|paiera|prend(ra)? en charge|indemnis)/i, 'dire que l\'assureur doit accepter la vidéo ou payer'],
      [/(l[ée]gal (partout|dans tous)|100 ?% l[ée]gal)/i, 'dire que c\'est légal partout']
    ]
  }
};

// La famille d'une boutique (ou null) : d'après le nom du produit, sa fiche chez le fournisseur et la boutique
function familleDe(b) {
  if (!b) return null;
  const p = b.produit || {}, s = b.source || {}, c = b.contenu || {};
  const textes = [p.nom, p.nom_original, p.categorie, s.titre, (s.cj || {}).nom, c.titre_produit, b.nom, ((b.appro || {}).nom)].filter(Boolean).join(' · ');
  const id = Object.keys(FAMILLES).find((k) => FAMILLES[k].motif.test(textes));
  return id ? Object.assign({ id }, FAMILLES[id]) : null;
}
// Ce qu'un texte promet de trop pour sa famille : la liste des raisons (vide si rien)
function allegations(textes, fam) {
  if (!fam || !fam.interdits) return [];
  const t = [].concat(textes || []).filter(Boolean).join(' \n ');
  return Array.from(new Set(fam.interdits.filter(([re]) => re.test(t)).map(([, raison]) => raison)));
}

module.exports = { FAMILLES, familleDe, allegations };
