// Les icônes de la vitrine (traits, 24 x 24, la couleur du texte). Celles de l'interface d'achat ici ; celles des
// bénéfices reprennent la bibliothèque des sites (lib/sites/theme.js) et quelques-unes en plus pour le e-commerce.
'use strict';
const T = require('../../sites/theme');

const P = {
  panier: '<path d="M5 7h14l-1.2 9.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z"/><path d="M9 7V6a3 3 0 0 1 6 0v1"/>',
  fermer: '<path d="M6 6l12 12M18 6L6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  moins: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  croix: '<path d="M7 7l10 10M17 7L7 17"/>',
  camion: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
  retour: '<path d="M9 7L4 12l5 5"/><path d="M4 12h11a5 5 0 0 1 0 10h-2"/>',
  cadenas: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  carte: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M3 9.5h18M7 15h4"/>',
  bulle: '<path d="M20 12a7.5 7.5 0 0 1-11 6.6L4 20l1.4-4.4A7.5 7.5 0 1 1 20 12z"/>',
  colis: '<path d="M12 3l8 4v10l-8 4-8-4V7z"/><path d="M4 7l8 4 8-4M12 11v10"/>',
  bas: '<path d="M6 9l6 6 6-6"/>',
  droite: '<path d="M9 6l6 6-6 6"/>',
  gauche: '<path d="M15 6l-6 6 6 6"/>',
  fleche: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  etoile: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.8z"/>',
  bouclier: '<path d="M12 3l7 3v5c0 4.5-3 8.2-7 10-4-1.8-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  horloge: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  courrier: '<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
  // en plus pour les bénéfices
  batterie: '<rect x="3" y="7.5" width="16" height="9" rx="2"/><path d="M21 10.5v3M6.5 10.5v3M9.5 10.5v3"/>',
  lune: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  son: '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  recycle: '<path d="M7.5 19.5h9l-2-3.5M4.5 13l-1.5 2.6 2.7 4M10 4.5l-1.6 2.7L12 13M16.5 7.5L19.5 13l-1.6 2.7"/><path d="M14 4.5h-4l2 3.5"/>',
  patte: '<circle cx="7" cy="9.5" r="1.8"/><circle cx="11" cy="6.5" r="1.8"/><circle cx="15.5" cy="7" r="1.8"/><circle cx="18" cy="11" r="1.8"/><path d="M8.5 17c0-2.6 2-5 4.5-5s4 1.8 4 4c0 2-1.5 3.2-3.2 3.2-1 0-1.6-.5-2.5-.5-1.1 0-1.6.8-2.6.8-.9 0-.2-.9-.2-2.5z"/>',
  bebe: '<circle cx="12" cy="8" r="4"/><path d="M6 21c.8-3.5 3.2-5.5 6-5.5s5.2 2 6 5.5"/><path d="M10.5 8h.01M13.5 8h.01"/>',
  poids: '<path d="M7 9h10l2 11H5z"/><circle cx="12" cy="6" r="2.5"/>',
  regle: '<path d="M3 15l12-12 6 6-12 12z"/><path d="M7 11l2 2M10 8l1.5 1.5M13 5l2 2"/>',
  aimant: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/><path d="M6 8h4M14 8h4"/>',
  lumiere: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  cadeau: '<rect x="4" y="9" width="16" height="11" rx="1.5"/><path d="M3 9h18M12 9v11"/><path d="M12 9c-2.5 0-4.5-1-4.5-3a2 2 0 0 1 4.5-.5c.5 1 0 3.5 0 3.5s-.5-2.5 0-3.5a2 2 0 0 1 4.5.5c0 2-2 3-4.5 3z"/>',
  main: '<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5M14 10.5V6.5a1.5 1.5 0 0 1 3 0V14c0 4-2.5 7-6.5 7-2.5 0-4-1.2-5.5-3.5L3.7 14.6a1.5 1.5 0 0 1 2.4-1.8L8 15"/>',
  plume: '<path d="M20 4c-8 0-13 5-14 14l-2 2"/><path d="M8 16c4 0 9-3 10-9"/>',
  vague: '<path d="M3 9c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/><path d="M3 15c2.5-2 4.5-2 7 0s4.5 2 7 0 3-1.5 4-1"/>',
  flamme: '<path d="M12 21c-4 0-7-2.7-7-6.5 0-3 2-5.2 3.5-6.8.3 1.8 1.2 3 2.5 3.3C11 7 12.5 4.5 14.5 3c.2 3 1.5 4.6 2.8 6.1C18.6 10.6 19 12.2 19 14.5 19 18.3 16 21 12 21z"/>',
  voyage: '<rect x="5" y="7" width="14" height="12" rx="2"/><path d="M9 7V5h6v2M5 12h14"/>',
  telephone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  casque: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>'
};

function svg(nom, classe) {
  const p = P[nom];
  if (p) return '<svg class="' + (classe || 'ic') + '" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' + p + '</svg>';
  if (T.NOMS_ICONES.indexOf(nom) >= 0) return T.icone(nom).replace('class="ic"', 'class="' + (classe || 'ic') + '"');
  return svg('check', classe);
}
// les icônes qu'un agent peut choisir pour un bénéfice
const BENEFICES = Array.from(new Set(['batterie', 'lune', 'son', 'recycle', 'patte', 'bebe', 'poids', 'regle', 'aimant', 'lumiere', 'cadeau', 'main', 'plume', 'vague', 'flamme', 'voyage', 'telephone', 'casque', 'bouclier', 'horloge', 'etoile', 'colis']
  .concat(T.NOMS_ICONES.filter((n) => ['whatsapp', 'devis', 'imprimante', 'panneau', 'toit', 'rouleau', 'diplome', 'tel', 'mail', 'pin', 'fleche', 'route', 'bateau', 'equipe'].indexOf(n) < 0))));

module.exports = { svg, BENEFICES, NOMS: Object.keys(P) };
