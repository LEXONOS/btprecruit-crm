// Le plan de la ville : où va chaque maison, la géométrie du campus de Novalemo (ses services, ses places, son parc),
// les mesures du Comptoir et de la Bourse. Les bâtiments et la vie des agents lisent les mêmes chiffres.
import { ESPACE, RAD, PLANCHER } from './outils.js';
import * as THREE from '../../vendor/three-0.170.0.module.min.js';

// Le campus de Novalemo : 27 places sur l'anneau, par services. Le passage (225°) regarde la tour.
export const CAMPUS = { x: 32.5, z: 32.5, R: 13.6, r: 8.4, siege: 9.95, bureau: 10.9, couloir: 9.05, allee: 5.6, pelouse: 15.5, porte: 225, ouverture: 26, portes: [45, 135, 315] };
CAMPUS.f0 = CAMPUS.porte + CAMPUS.ouverture / 2;
CAMPUS.f1 = CAMPUS.porte - CAMPUS.ouverture / 2 + 360;
export const PLACES = 27;
export const PAS_PLACE = (CAMPUS.f1 - CAMPUS.f0) / PLACES;
export const angPlace = (i) => CAMPUS.f0 + (i + 0.5) * PAS_PLACE;
// chaque service a sa couleur : son tapis au sol (pâle) et ses agents (franche), comme son enseigne
export const SECTEURS = [
  { id: 'direction', nom: 'Direction', debut: 0, places: 6, teinte: '#F4E6C2', ton: '#E2B451', agents: ['dg_novalemo', 'dircom_novalemo', 'rh_novalemo', 'analyste', 'partenaires', 'inbound'] },
  { id: 'production', nom: 'Production des sites', debut: 7, places: 8, teinte: '#E6DEFF', ton: '#A086FF', agents: ['chef_prod', 'portfolio', 'demo', 'da', 'photos', 'critique', 'juridique', 'livraison'] },
  { id: 'prospection', nom: 'Prospection', debut: 16, places: 5, teinte: '#D6F1E5', ton: '#3FBF8C', agents: ['contacts', 'chasse_domaines', 'chasse_maps', 'chasse_registre', 'chasse_reseaux'] },
  { id: 'ecriture', nom: 'Pôle écriture', debut: 22, places: 5, teinte: '#DDE7FF', ton: '#6A8DFF', agents: ['emailing', 'plume', 'redacteur', 'relanceur', 'reponses'] }
];
export const BANCS = [0, 100, 170, 270];          // les bancs du parc (angle), deux places chacun
export const BANCS_DEHORS = [211, 239];           // près du passage, tournés vers la ville
export const TABLE = { r: 3.8, f: 65, rayon: 1.3 };
export const ARBRES_PARC = [20, 85, 115, 160, 190, 255, 290, 345];
export const ARBRES_PELOUSE = [160, 186, 262, 286];

// Où va chaque entreprise : la tour au centre, Novalemo devant, les autres sur les îlots ; la Bourse sur son îlot,
// au bout de l'avenue ; une entreprise de plus prend un lot de la colonne de l'ouest, au bord de la marina
export const LOTS = { groupe: [0, 0], novalemo: [CAMPUS.x, CAMPUS.z], studio3d: [0, ESPACE], comptoir: [-ESPACE, ESPACE], labo: [-ESPACE, 0], conformite: [0, -ESPACE], leads: [ESPACE, -ESPACE], fiches: [ESPACE, 0], recover: [-ESPACE, -ESPACE], bourse: [69, ESPACE / 2] };
export const LIBRES = [[-2 * ESPACE, 0], [-2 * ESPACE, ESPACE], [-2 * ESPACE, -ESPACE]];
// tous les lots de la grille (ceux qu'aucune maison n'occupe deviennent un quartier)
export const TOUS_LOTS = [[0, 0], [0, ESPACE], [-ESPACE, ESPACE], [-ESPACE, 0], [0, -ESPACE], [ESPACE, -ESPACE], [ESPACE, 0], [-ESPACE, -ESPACE]].concat(LIBRES);

// la Bourse sur son îlot ; le Comptoir sur son lot (le magasin, trois étages de bureaux)
export const BOURSE = { ile: 16, w: 11, d: 11, bx: 0.5, bz: 0, socle: 0.15, rdc: 4.4, etage: 4.0, dalle: 0.32, rayon: 5.05, bande: 2.2 };
export const COMPTOIR = { w: 15, d: 14, ox: -2, oz: -2.5, rdc: 4.6, etage: 4.4, dalle: 0.35, socle: 0.15 };
// les pièces ouvertes, vues comme une maison de poupée
export const STYLE = {
  studio3d: { w: 20.5, d: 17, decor: 'studio' },   // 18 postes : la salle d'écriture et la fabrication
  ecom: { w: 15, d: 13, decor: 'entrepot' },
  labo: { w: 14, d: 12, decor: 'labo' }
};

// sur l'anneau : 0 à l'entrée du passage, 334 à l'autre bord (le passage lui-même est au-delà : on ne le traverse jamais)
export const uDe = (f) => ((f - CAMPUS.f0) % 360 + 360) % 360;
export const AMPLEUR = CAMPUS.f1 - CAMPUS.f0;
// orientations sur l'anneau : X local le long de l'anneau, Z local vers le centre ; regarder vers l'extérieur
export const ryTangent = (f) => Math.atan2(-Math.cos(f * RAD), -Math.sin(f * RAD));
export const ryDehors = (f) => Math.atan2(Math.cos(f * RAD), Math.sin(f * RAD));
export const wP = (r, f, y) => new THREE.Vector3(CAMPUS.x + r * Math.cos(f * RAD), y, CAMPUS.z + r * Math.sin(f * RAD));
export function tabourets() {
  const t = wP(TABLE.r, TABLE.f, 0);
  return [20, 110, 200, 290].map(function (d) {
    const x = t.x + TABLE.rayon * Math.cos((TABLE.f - 45 + d) * RAD), z = t.z + TABLE.rayon * Math.sin((TABLE.f - 45 + d) * RAD);
    return { x: x, z: z, ry: Math.atan2(t.x - x, t.z - z) };
  });
}
export const PLANCHER_CAMPUS = PLANCHER;
