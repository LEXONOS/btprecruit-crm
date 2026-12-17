// Le calendrier des fêtes de la ville : ce que la maquette met dans ses rues selon la date (heure locale du navigateur).
// Noël (marché, sapin, guirlandes), le Nouvel An et le 14 Juillet (feux d'artifice la nuit), le Carnaval (fanions aux
// couleurs des groupes, jusqu'au mercredi des Cendres), Pâques, la Saint-Valentin, la Fête de la musique (une scène) et
// Halloween. Hors fêtes : rien de plus, la ville vit simplement. Pour voir une fête à l'avance : ?fete=carnaval dans
// l'adresse (noel, nouvel_an, carnaval, saint_valentin, paques, fete_musique, quatorze_juillet, halloween, aucune).

export const FETES = {
  noel: { id: 'noel', nom: 'Noël', ampoules: ['#FFE3A3', '#FF5A5F', '#36C98A', '#FFD23F', '#FFF4DE'], guirlandes: true, sapin: true, marche: true, toit: true },
  nouvel_an: { id: 'nouvel_an', nom: 'Nouvel An', ampoules: ['#FFE3A3', '#FFD23F', '#FFF4DE', '#8FB2FF', '#FF5A5F'], guirlandes: true, sapin: true, marche: true, toit: true, feux: ['#FFD23F', '#FF5A5F', '#7FD8FF', '#B98CFF', '#FFFFFF'] },
  carnaval: { id: 'carnaval', nom: 'Carnaval', ampoules: ['#FFD23F', '#3BB273', '#E15554', '#3D70B2', '#9B7BEA'], fanions: ['#FFD23F', '#3BB273', '#E15554', '#3D70B2', '#9B7BEA'], guirlandes: true },
  saint_valentin: { id: 'saint_valentin', nom: 'Saint-Valentin', ampoules: ['#FF5C8A', '#FFA3BC', '#FFF0F4', '#E8355B'], guirlandes: true },
  paques: { id: 'paques', nom: 'Pâques', fanions: ['#FFC9DF', '#BFE0FF', '#CDEFC2', '#FFEFA6', '#DCCBFF'], oeufs: true },
  fete_musique: { id: 'fete_musique', nom: 'Fête de la musique', ampoules: ['#FF5A5F', '#FFD23F', '#36C98A', '#4FA3FF', '#B37BFF'], guirlandes: true, scene: true },
  quatorze_juillet: { id: 'quatorze_juillet', nom: '14 Juillet', fanions: ['#2853D8', '#FFFFFF', '#E5484D'], feux: ['#2F6BFF', '#FFFFFF', '#FF4B55', '#FFD23F'] },
  halloween: { id: 'halloween', nom: 'Halloween', ampoules: ['#FF8A1F', '#9461FF', '#FFB347', '#FF8A1F'], guirlandes: true, citrouilles: true }
};

// Le dimanche de Pâques (algorithme de Meeus, Jones et Butcher), en date locale
export function paques(an) {
  const a = an % 19, b = Math.floor(an / 100), c = an % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mois = Math.floor((h + l - 7 * m + 114) / 31), jour = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(an, mois - 1, jour);
}

const JOUR = 86400000;
const jourDe = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const ecart = (a, b) => Math.round((jourDe(a) - jourDe(b)) / JOUR);   // en jours, a - b

// La fête du jour (ou null). « force » : l'identifiant d'une fête à montrer quelle que soit la date (« aucune » : rien)
export function fete(date, force) {
  if (force) return force === 'aucune' ? null : (FETES[force] || null);
  const d = date || new Date(), an = d.getFullYear(), m = d.getMonth() + 1, j = d.getDate();
  if ((m === 12 && j === 31) || (m === 1 && j === 1)) return FETES.nouvel_an;
  if (m === 12 || (m === 1 && j <= 6)) return FETES.noel;
  const e = ecart(d, paques(an));                            // en jours depuis Pâques (négatif avant)
  // le carnaval : de l'Épiphanie au mercredi des Cendres (46 jours avant Pâques), le jour où Vaval brûle
  if ((m === 1 && j >= 7) || ((m === 2 || m === 3) && e <= -46)) return FETES.carnaval;
  if (m === 2 && j >= 12 && j <= 14) return FETES.saint_valentin;
  if (e >= -2 && e <= 1) return FETES.paques;
  if (m === 6 && j === 21) return FETES.fete_musique;
  if (m === 7 && (j === 13 || j === 14)) return FETES.quatorze_juillet;
  if (m === 10 && j >= 25) return FETES.halloween;
  return null;
}
