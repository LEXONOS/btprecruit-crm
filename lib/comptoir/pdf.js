'use strict';
// Un PDF écrit à la main : des pages A4, du texte en Helvetica (police standard de tout lecteur PDF, rien à
// embarquer), des traits et des aplats. Assez pour une facture, sans aucune dépendance.
// Les coordonnées se donnent depuis le coin haut gauche, en points (1 point = 1/72 de pouce).
const LARGEUR = 595.28, HAUTEUR = 841.89;

// Les chasses d'Helvetica et d'Helvetica-Bold (métriques Adobe, pour mille), du code 32 au code 126
const CHASSES = {
  normal: [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
  gras: [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584]
};
// Les lettres accentuées ont la chasse de leur lettre de base ; quelques signes ont la leur
const BASES = 'AAAAAA.CEEEEIIII.NOOOOO.OUUUUY..aaaaaa.ceeeeiiii.nooooo.ouuuuy.y';   // codes 192 à 255
const SIGNES = { 128: 556, 133: 1000, 140: 1000, 145: 222, 146: 222, 147: 333, 148: 333, 149: 350, 150: 556, 151: 1000, 156: 944, 160: 278, 167: 556, 169: 737, 171: 556, 174: 737, 176: 400, 178: 333, 183: 278, 187: 556, 198: 1000, 215: 584, 216: 778, 230: 889, 247: 584, 248: 611 };
// Les caractères hors de la plage latine que la page de code Windows-1252 sait écrire
const CP1252 = { 0x20ac: 128, 0x201a: 130, 0x0192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x02c6: 136, 0x2030: 137, 0x0160: 138, 0x2039: 139, 0x0152: 140, 0x017d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147, 0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x02dc: 152, 0x2122: 153, 0x0161: 154, 0x203a: 155, 0x0153: 156, 0x017e: 158, 0x0178: 159, 0x202f: 160, 0x2009: 32, 0x2011: 45 };

// Le texte en octets Windows-1252 (ce que la police sait écrire) ; un caractère inconnu devient « ? »
function octets(texte) {
  const s = String(texte == null ? '' : texte).normalize('NFC'), out = [];
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (c === 9 || c === 10 || c === 13) out.push(32);
    else if (c < 32 || c === 127) continue;
    else if (c < 128 || (c >= 160 && c <= 255)) out.push(c);
    else out.push(CP1252[c] != null ? CP1252[c] : 63);
  }
  return out;
}
function chasse(code, gras) {
  const t = gras ? CHASSES.gras : CHASSES.normal;
  if (code >= 32 && code <= 126) return t[code - 32];
  if (SIGNES[code] != null) return SIGNES[code];
  if (code >= 192) { const b = BASES[code - 192]; if (b !== '.') { const w = t[b.charCodeAt(0) - 32]; return (b === 'i' ? 278 : w); } }
  return 556;
}
// La largeur d'un texte, en points
function largeur(texte, taille, gras) { return octets(texte).reduce((s, c) => s + chasse(c, gras), 0) * taille / 1000; }
// Un texte coupé en lignes qui tiennent dans une largeur (aux espaces ; un mot trop long est coupé)
function couper(texte, max, taille, gras) {
  const lignes = [];
  for (const para of String(texte == null ? '' : texte).split(/\n/)) {
    let ligne = '';
    for (let mot of para.split(/\s+/).filter(Boolean)) {
      while (largeur(mot, taille, gras) > max && mot.length > 1) {
        let k = mot.length - 1;
        while (k > 1 && largeur(mot.slice(0, k), taille, gras) > max) k--;
        if (ligne) { lignes.push(ligne); ligne = ''; }
        lignes.push(mot.slice(0, k)); mot = mot.slice(k);
      }
      const essai = ligne ? ligne + ' ' + mot : mot;
      if (largeur(essai, taille, gras) <= max) ligne = essai; else { if (ligne) lignes.push(ligne); ligne = mot; }
    }
    lignes.push(ligne);
  }
  return lignes;
}
const n2 = (x) => (Math.round(Number(x) * 100) / 100).toString();
function rvb(hex) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(hex || ''));
  return (m ? [m[1], m[2], m[3]] : ['00', '00', '00']).map((x) => n2(parseInt(x, 16) / 255)).join(' ');
}
function chaine(texte) {
  return '(' + Buffer.from(octets(texte)).toString('latin1').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)') + ')';
}

// Une page : on y pose du texte, des traits, des aplats
function page() {
  const ops = [];
  const p = {
    ops,
    // o : { taille, gras, couleur, aligne: 'gauche' | 'droite' | 'centre' } ; x est le bord gauche, le bord droit ou le centre
    texte(x, y, texte, o) {
      o = o || {};
      const taille = o.taille || 10, l = largeur(texte, taille, o.gras);
      const x0 = o.aligne === 'droite' ? x - l : o.aligne === 'centre' ? x - l / 2 : x;
      ops.push('BT /' + (o.gras ? 'F2' : 'F1') + ' ' + n2(taille) + ' Tf ' + rvb(o.couleur || '#111111') + ' rg ' + n2(x0) + ' ' + n2(HAUTEUR - y) + ' Td ' + chaine(texte) + ' Tj ET');
      return l;
    },
    // un paragraphe coupé à la largeur donnée ; rend la position du bas
    paragraphe(x, y, texte, max, o) {
      o = o || {};
      const taille = o.taille || 10, pas = o.interligne || taille * 1.38;
      const lignes = couper(texte, max, taille, o.gras).slice(0, o.lignes || 99);
      lignes.forEach((l, k) => p.texte(x, y + k * pas, l, o));
      return y + lignes.length * pas;
    },
    trait(x1, y1, x2, y2, o) { o = o || {}; ops.push(rvb(o.couleur || '#cccccc') + ' RG ' + n2(o.epaisseur || 0.75) + ' w ' + n2(x1) + ' ' + n2(HAUTEUR - y1) + ' m ' + n2(x2) + ' ' + n2(HAUTEUR - y2) + ' l S'); },
    aplat(x, y, l, h, couleur) { ops.push(rvb(couleur || '#f2f2f2') + ' rg ' + n2(x) + ' ' + n2(HAUTEUR - y - h) + ' ' + n2(l) + ' ' + n2(h) + ' re f'); }
  };
  return p;
}

// Le fichier : le catalogue, les pages, les deux polices, puis chaque page et son contenu
function fichier(pages, infos) {
  infos = infos || {};
  const objets = [];
  const poser = (corps) => { objets.push(corps); return objets.length; };
  poser('<< /Type /Catalog /Pages 2 0 R /Lang (fr-FR) >>');
  poser('');                                                   // les pages : écrit plus bas, quand leurs numéros sont connus
  poser('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  poser('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const refs = [];
  for (const pg of pages) {
    // (une liasse de centaines de pages se compresse : trois à quatre fois moins lourde ; une pièce seule reste lisible telle quelle)
    const brut = Buffer.from(pg.ops.join('\n'), 'latin1'), flux = infos.compresser ? require('zlib').deflateSync(brut, { level: 9 }) : brut;
    const contenu = poser(Buffer.concat([Buffer.from('<< /Length ' + flux.length + (infos.compresser ? ' /Filter /FlateDecode' : '') + ' >>\nstream\n', 'latin1'), flux, Buffer.from('\nendstream', 'latin1')]));
    refs.push(poser('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + LARGEUR + ' ' + HAUTEUR + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contenu + ' 0 R >>'));
  }
  objets[1] = '<< /Type /Pages /Kids [' + refs.map((r) => r + ' 0 R').join(' ') + '] /Count ' + refs.length + ' >>';
  const d = infos.date instanceof Date ? infos.date : new Date();
  const horodatage = 'D:' + d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + 'Z';
  const info = poser('<< /Title ' + chaine(infos.titre || '') + ' /Author ' + chaine(infos.auteur || '') + ' /Producer ' + chaine('Le Comptoir') + ' /CreationDate (' + horodatage + ') >>');
  const morceaux = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')], positions = [];
  let taille = morceaux[0].length;
  objets.forEach((corps, k) => {
    positions.push(taille);
    const b = Buffer.concat([Buffer.from((k + 1) + ' 0 obj\n', 'latin1'), Buffer.isBuffer(corps) ? corps : Buffer.from(corps, 'latin1'), Buffer.from('\nendobj\n', 'latin1')]);
    morceaux.push(b); taille += b.length;
  });
  const table = 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n' + positions.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objets.length + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + taille + '\n%%EOF\n';
  morceaux.push(Buffer.from(table, 'latin1'));
  return Buffer.concat(morceaux);
}

module.exports = { LARGEUR, HAUTEUR, octets, largeur, couper, page, fichier };
