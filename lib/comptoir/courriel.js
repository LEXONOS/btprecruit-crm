// Les emails des boutiques, en HTML. La version HTML est un RENDU de la version texte : le texte reste la source (c'est
// lui que les tests et la loi lisent), le HTML le met en page à la marque de la boutique. Les deux partent ensemble
// (multipart/alternative), et ne peuvent pas dire deux choses différentes.
//
// Fait pour tous les logiciels de messagerie : tableaux, styles en ligne, 600 px au plus, aucune image, aucune police
// distante, aucun script. La marque est écrite en toutes lettres (un logo en image serait bloqué une fois sur deux).
// Tout texte est échappé ; seuls les liens https deviennent des liens.
'use strict';
const DA = require('./directions');
const T = require('../sites/theme');

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const POLICE = '-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif';
const URL_RE = /https:\/\/[^\s<>"']+/g;      // (pour remplacer : toutes les adresses d'un texte)
const A_URL = /https:\/\/[^\s<>"']+/;         // (pour tester : y en a-t-il une ?)
const MONTANT = /^[-+]?\d[\d\s\u00a0\u202f.,]*\s?(€|\$|EUR|USD)$/;
// une adresse en fin de phrase ne garde pas la ponctuation qui la suit
const nette = (u) => u.replace(/[.,;:!?)\]»]+$/, '');

// Les couleurs de l'email : celles de la boutique, sur une carte toujours blanche (lisible partout)
function couleurs(b) {
  const da = (b && b.da) || {};
  let p = da.palette && da.palette.btn ? da.palette : null;
  if (!p) { try { p = DA.palette({ direction: da.direction, accent: da.accent_choisi }); } catch (e) { p = {}; } }
  const carte = '#ffffff', encre = '#1c1c1a', doux = '#5c5b57', ligne = '#e6e4de';
  const ok = (x) => T.valideHex(x);
  // autour de la carte : le fond de la boutique s'il est clair, sinon un gris chaud
  const fond = !p.sombre && ok(p.fond) && T.contraste(p.fond, '#000000') > 12 ? ok(p.fond) : '#f3f2ee';
  // le bouton : celui de la boutique s'il se détache du blanc et que son texte s'y lit ; sinon l'encre
  let btn = ok(p.btn), surBtn = ok(p.sur_btn);
  if (!btn || !surBtn || T.contraste(btn, carte) < 1.6 || T.contraste(surBtn, btn) < 4.5) { btn = encre; surBtn = '#ffffff'; }
  // les liens : l'accent de la boutique s'il se lit sur blanc, sinon assombri jusqu'à se lire
  let lien = ok(p.accent_texte) || ok(p.accent) || encre;
  if (T.contraste(lien, carte) < 4.5) { try { lien = T.lisible(lien, carte, 4.6) || encre; } catch (e) { lien = encre; } }
  if (!ok(lien) || T.contraste(lien, carte) < 4.5) lien = encre;
  return { fond, carte, encre, doux, ligne, btn, surBtn, lien };
}

// La ponctuation française ne passe jamais seule à la ligne : l'espace avant « : ; ! ? » et dans les guillemets est insécable
const fr = (h) => h.replace(/ ([:;!?»])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
// Un morceau de texte : échappé, ses adresses https devenues des liens (le texte du lien est l'adresse, sans « https:// »)
function enLigne(s, c) {
  let out = '', i = 0;
  const str = String(s);
  str.replace(URL_RE, (brut, pos) => {
    const u = nette(brut);
    out += fr(esc(str.slice(i, pos))) + '<a href="' + esc(u) + '" style="color:' + c.lien + ';text-decoration:underline;overflow-wrap:anywhere;">' + esc(u.replace(/^https:\/\//, '').replace(/\/$/, '')) + '</a>';
    i = pos + u.length;
    return brut;
  });
  return out + fr(esc(str.slice(i)));
}
// « Suivre le colis : https://… » seul sur sa ligne : le libellé devient le lien
function ligneLien(l) { const m = /^(.{2,70}?) : (https:\/\/[^\s<>"']+)$/.exec(l.trim()); return m ? { texte: m[1], url: nette(m[2]) } : null; }

// Le corps : les blocs du texte (séparés par une ligne vide), un par un
function corps(texte, c, o) {
  const blocs = String(texte || '').replace(/\r/g, '').split(/\n{2,}/).map((x) => x.replace(/^\n+|\n+$/g, '')).filter((x) => x.trim());
  const bouton = o.bouton && /^https:\/\//.test(String(o.bouton.url || '')) ? { texte: String(o.bouton.texte || 'Ouvrir'), url: nette(String(o.bouton.url)) } : null;
  let boutonPose = false;
  const marque = String(o.marque || '').trim();
  const out = [];
  const cell = (html, style) => '<tr><td class="px" style="padding:0 32px;' + (style || '') + '">' + html + '</td></tr>';
  const pBouton = () => { boutonPose = true; return cell('<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 6px;"><tr><td bgcolor="' + c.btn + '" style="background:' + c.btn + ';border-radius:10px;"><a href="' + esc(bouton.url) + '" style="display:inline-block;padding:13px 24px;font:600 16px/1.2 ' + POLICE + ';color:' + c.surBtn + ';text-decoration:none;">' + esc(bouton.texte) + '</a></td></tr></table>'); };
  blocs.forEach((bloc, k) => {
    let lignes = bloc.split('\n');
    // la signature (le nom de la boutique, puis son adresse) : elle va dans le pied
    if (k === blocs.length - 1 && marque && lignes[0].trim() === marque) return;
    // une liste : chaque ligne commence par un tiret (un titre court peut la précéder). « libellé : montant » se range
    // en deux colonnes, le montant à droite ; « libellé : valeur », le libellé en gris à gauche
    const titree = lignes.length > 1 && !/^- /.test(lignes[0]) && lignes[0].length <= 60 && lignes.slice(1).every((l) => /^- /.test(l));
    if (titree || lignes.every((l) => /^- /.test(l))) {
      const bord = 'border-top:1px solid ' + c.ligne + ';', f = 'font:400 15px/1.5 ' + POLICE + ';color:' + c.encre + ';';
      const rangs = (titree ? lignes.slice(1) : lignes).map((l) => {
        const t = l.slice(2), i = t.lastIndexOf(' : ');
        const a = i > 0 ? t.slice(0, i) : t, v = i > 0 ? t.slice(i + 3) : '';
        if (v && !A_URL.test(v) && MONTANT.test(v.trim())) return '<tr><td style="padding:10px 0;' + bord + f + '">' + enLigne(a, c) + '</td><td align="right" style="padding:10px 0 10px 16px;' + bord + 'font:600 15px/1.5 ' + POLICE + ';color:' + c.encre + ';white-space:nowrap;vertical-align:top;">' + esc(v) + '</td></tr>';
        if (v && !A_URL.test(v) && a.length <= 32 && t.indexOf(' : ') === i) return '<tr><td width="38%" style="width:38%;padding:10px 12px 10px 0;' + bord + 'font:400 14px/1.5 ' + POLICE + ';color:' + c.doux + ';vertical-align:top;">' + esc(a) + '</td><td style="padding:10px 0;' + bord + f + 'vertical-align:top;">' + esc(v) + '</td></tr>';
        return '<tr><td colspan="2" style="padding:10px 0;' + bord + f + '">' + enLigne(t, c) + '</td></tr>';
      });
      if (titree) out.push(cell('<p style="margin:24px 0 0;font:600 12.5px/1.4 ' + POLICE + ';color:' + c.doux + ';letter-spacing:.06em;text-transform:uppercase;">' + esc(lignes[0]) + '</p>'));
      out.push(cell('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:' + (titree ? '8px' : '18px') + ' 0 0;border-bottom:1px solid ' + c.ligne + ';">' + rangs.join('') + '</table>'));
      return;
    }
    // un paragraphe ; la ligne du bouton en sort, et le bouton prend sa place
    let ici = false;
    if (bouton && !boutonPose) {
      const reste = lignes.filter((l) => { const x = ligneLien(l); if (x && x.url === bouton.url) { ici = true; return false; } return true; });
      if (ici) lignes = reste;
      else if (lignes.some((l) => l.indexOf(bouton.url) >= 0)) {
        // l'adresse du bouton est au milieu d'une phrase (« Suivi de votre commande : https://… ») : la phrase la perd
        lignes = lignes.map((l) => l.replace(new RegExp('\\s*[^.!?\\n]{0,80} : ' + bouton.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?=\\s|$)', 'g'), '').trimEnd());
        ici = true;
      }
    }
    const html = lignes.filter((l) => l.trim()).map((l) => { const x = ligneLien(l); return x ? '<a href="' + esc(x.url) + '" style="color:' + c.lien + ';text-decoration:underline;font-weight:600;">' + esc(x.texte) + '</a>' : enLigne(l, c); }).join('<br>');
    if (html) out.push(cell('<p style="margin:16px 0 0;font:400 16px/1.6 ' + POLICE + ';color:' + c.encre + ';">' + html + '</p>'));
    if (ici) out.push(pBouton());
  });
  if (bouton && !boutonPose) out.push(pBouton());
  return out.join('');
}

// L'annexe : des informations à garder (le rappel du contrat, le formulaire de rétractation), en petits caractères sous
// le message. Le premier bloc est son titre. Seules les adresses de la boutique y deviennent des liens.
function annexe(texte, c, site) {
  const blocs = String(texte || '').replace(/\r/g, '').split(/\n{2,}/).map((x) => x.replace(/^\n+|\n+$/g, '')).filter((x) => x.trim());
  if (!blocs.length) return '';
  const lien = (s) => {
    let out = '', i = 0;
    const str = String(s);
    str.replace(URL_RE, (brut, pos) => {
      const u = nette(brut);
      out += fr(esc(str.slice(i, pos))) + (site && u.indexOf(site) === 0 ? '<a href="' + esc(u) + '" style="color:' + c.doux + ';text-decoration:underline;overflow-wrap:anywhere;">' + esc(u.replace(/^https:\/\//, '').replace(/\/$/, '')) + '</a>' : esc(u.replace(/^https:\/\//, '').replace(/\/$/, '')));
      i = pos + u.length;
      return brut;
    });
    return out + fr(esc(str.slice(i)));
  };
  const cell = (h) => '<tr><td class="px" style="padding:0 32px;">' + h + '</td></tr>';
  return '<tr><td class="px" style="padding:26px 32px 0;"><div style="border-top:1px solid ' + c.ligne + ';font-size:0;line-height:0;">&nbsp;</div></td></tr>' +
    cell('<p style="margin:18px 0 0;font:600 12.5px/1.4 ' + POLICE + ';color:' + c.doux + ';letter-spacing:.06em;text-transform:uppercase;">' + esc(blocs[0]) + '</p>') +
    blocs.slice(1).map((bl) => cell('<p style="margin:10px 0 0;font:400 13px/1.6 ' + POLICE + ';color:' + c.doux + ';">' + bl.split('\n').map(lien).join('<br>') + '</p>')).join('');
}

// L'email complet. o = { sujet, texte, titre (le sujet par défaut), bouton: { texte, url }, apercu, adresse (celle de la
// boutique), annexe (des informations à garder, en petits caractères sous le message) }
function html(b, o) {
  o = o || {};
  const c = couleurs(b);
  const marque = String(((b && b.marque) || {}).nom || (b && b.nom) || '').trim();
  const titre = String(o.titre || o.sujet || '').trim();
  // l'aperçu (la ligne grise à côté de l'objet dans la boîte de réception) : la première vraie phrase
  const blocs = String(o.texte || '').replace(/\r/g, '').split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
  const apercu = String(o.apercu || blocs.find((x) => !/^Bonjour\b/.test(x)) || '').replace(/\s+/g, ' ').slice(0, 140);
  const site = /^https:\/\//.test(String(o.adresse || '')) ? nette(String(o.adresse)) : null;
  return '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>' + esc(o.sujet || titre) + '</title>' +
    '<style>@media (max-width:480px){.px{padding-left:20px!important;padding-right:20px!important}.h1{font-size:21px!important}}</style></head>' +
    '<body style="margin:0;padding:0;background:' + c.fond + ';-webkit-text-size-adjust:100%;">' +
    (apercu ? '<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">' + esc(apercu) + '</div>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + c.fond + ';"><tr><td align="center" style="padding:28px 12px;">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:' + c.carte + ';border:1px solid ' + c.ligne + ';border-radius:14px;overflow:hidden;">' +
    '<tr><td style="height:4px;background:' + c.btn + ';font-size:0;line-height:0;">&nbsp;</td></tr>' +
    '<tr><td class="px" style="padding:26px 32px 0;font:700 19px/1.2 ' + POLICE + ';color:' + c.encre + ';letter-spacing:-0.01em;">' + esc(marque) + '</td></tr>' +
    (titre ? '<tr><td class="px" style="padding:18px 32px 0;"><h1 class="h1" style="margin:0;font:700 24px/1.25 ' + POLICE + ';color:' + c.encre + ';letter-spacing:-0.015em;">' + esc(titre) + '</h1></td></tr>' : '') +
    corps(o.texte, c, { bouton: o.bouton, marque }) +
    annexe(o.annexe, c, site) +
    '<tr><td class="px" style="padding:26px 32px 0;"><div style="border-top:1px solid ' + c.ligne + ';font-size:0;line-height:0;">&nbsp;</div></td></tr>' +
    '<tr><td class="px" style="padding:16px 32px 26px;font:400 13px/1.55 ' + POLICE + ';color:' + c.doux + ';"><strong style="color:' + c.encre + ';font-weight:600;">' + esc(marque) + '</strong>' +
    (site ? '<br><a href="' + esc(site) + '" style="color:' + c.doux + ';text-decoration:underline;">' + esc(site.replace(/^https:\/\//, '').replace(/\/$/, '')) + '</a>' : '') + '</td></tr>' +
    '</table></td></tr></table></body></html>';
}

module.exports = { html, couleurs, corps, annexe, esc };
