// La porte de l'usine : la seule entrée de la tour ouverte sans session. Elle n'accepte que l'usine (GitHub Actions),
// qui présente le secret partagé posé par la tour (HQ_USINE_SECRET), et elle ne fait que trois choses : donner la
// commande d'un travail, donner les liens d'envoi de ses fichiers, recevoir son compte rendu. Six usines : le Studio
// 3D des vidéos (commande, televerser, fini), le montage du studio des créatrices (montage, montage_televerser,
// montage_fini), les pubs vidéo du Comptoir (pub, pub_televerser, pub_fini), le studio 3D des produits du Comptoir
// (rendu3d, rendu3d_televerser, rendu3d_partie) et le dérushage des vraies vidéos du produit (rushes,
// rushes_televerser, rushes_clip), les plateaux du Comptoir (plateau, plateau_televerser, plateau_partie).
'use strict';
const crypto = require('crypto');
const F = require('../lib/studio/fabrication');
const FC = require('../lib/createurs/fabrication');
const VI = require('../lib/comptoir/equipe/videos');
const M3 = require('../lib/comptoir/equipe/modele3d');
const RU = require('../lib/comptoir/equipe/rushes');
const PL = require('../lib/comptoir/equipe/plateaux');
const { open } = require('../lib/db');

function json(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
function bonSecret(req) {
  const attendu = String(process.env.HQ_USINE_SECRET || '').trim();
  const recu = String(req.headers['x-usine'] || '');
  if (attendu.length < 32 || recu.length !== attendu.length) return false;
  return crypto.timingSafeEqual(Buffer.from(recu), Buffer.from(attendu));
}
const okId = (x) => /^\d{1,12}$/.test(String(x || ''));
const okLangue = (x) => /^[a-z]{2}$/.test(String(x || ''));

module.exports = async function (req, res) {
  try {
    if (!String(process.env.HQ_USINE_SECRET || '').trim()) return json(res, 503, { erreur: 'usine non branchée' });
    if (!bonSecret(req)) return json(res, 401, { erreur: 'refusé' });
    const db = open();
    if (!db) return json(res, 503, { erreur: 'base non branchée' });
    if (req.method === 'GET') {
      const q = req.query || Object.fromEntries(new URL(req.url || '/', 'http://x').searchParams);
      if (q.op === 'pub') {
        if (!okId(q.boutique)) return json(res, 400, { erreur: 'demande invalide' });
        const c = await VI.commande(db, Number(q.boutique));
        return json(res, c.code, c);
      }
      if (q.op === 'rushes') {
        if (!okId(q.boutique)) return json(res, 400, { erreur: 'demande invalide' });
        const c = await RU.commande(db, Number(q.boutique));
        return c ? json(res, 200, c) : json(res, 409, { erreur: 'rien à dérusher pour cette boutique' });
      }
      if (q.op === 'rendu3d') {
        if (!okId(q.boutique) || M3.PARTIES.indexOf(q.partie) < 0) return json(res, 400, { erreur: 'demande invalide' });
        const c = await M3.commande(db, Number(q.boutique), q.partie);
        return c ? json(res, 200, c) : json(res, 409, { erreur: 'rien à rendre pour cette boutique' });
      }
      if (q.op === 'plateau') {
        if (!okId(q.boutique) || PL.PARTIES.indexOf(Number(q.partie)) < 0) return json(res, 400, { erreur: 'demande invalide' });
        const c = await PL.commande(db, Number(q.boutique), Number(q.partie));
        return c ? json(res, 200, c) : json(res, 409, { erreur: 'rien à rendre pour cette boutique' });
      }
      if (['commande', 'montage'].indexOf(q.op) < 0 || !okId(q.video) || !okLangue(q.langue)) return json(res, 400, { erreur: 'demande invalide' });
      const c = q.op === 'montage' ? await FC.commande(db, Number(q.video), q.langue) : await F.commande(db, Number(q.video), q.langue);
      return json(res, c.code, c);
    }
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      if (b.op === 'pub_televerser' || b.op === 'pub_fini') {
        if (!okId(b.boutique) || typeof b.jeton !== 'string' || !/^[a-f0-9]{24}$/.test(b.jeton)) return json(res, 400, { erreur: 'demande invalide' });
        const r = b.op === 'pub_televerser' ? await VI.liensEnvoi(db, Number(b.boutique), b.jeton, Number(b.n), b.fichiers) : await VI.fin(db, Number(b.boutique), b.jeton, b);
        return json(res, r.code, r);
      }
      if (b.op === 'rushes_televerser' || b.op === 'rushes_clip') {
        if (!okId(b.boutique) || typeof b.jeton !== 'string' || !/^[a-f0-9]{24}$/.test(b.jeton) || !/^[a-f0-9]{8}$/.test(String(b.clip || ''))) return json(res, 400, { erreur: 'demande invalide' });
        const r = b.op === 'rushes_televerser' ? await RU.liensEnvoi(db, Number(b.boutique), b.jeton, b.clip, b.fichiers) : await RU.clipFini(db, Number(b.boutique), b.jeton, b);
        return json(res, r.code, r);
      }
      if (b.op === 'rendu3d_televerser' || b.op === 'rendu3d_partie') {
        if (!okId(b.boutique) || typeof b.jeton !== 'string' || !/^[a-f0-9]{24}$/.test(b.jeton) || M3.PARTIES.indexOf(b.partie) < 0) return json(res, 400, { erreur: 'demande invalide' });
        const r = b.op === 'rendu3d_televerser' ? await M3.liensEnvoi(db, Number(b.boutique), b.jeton, b.partie, b.fichiers) : await M3.partie(db, Number(b.boutique), b.jeton, b);
        return json(res, r.code, r);
      }
      if (b.op === 'plateau_televerser' || b.op === 'plateau_partie') {
        if (!okId(b.boutique) || typeof b.jeton !== 'string' || !/^[a-f0-9]{24}$/.test(b.jeton) || PL.PARTIES.indexOf(Number(b.partie)) < 0) return json(res, 400, { erreur: 'demande invalide' });
        const r = b.op === 'plateau_televerser' ? await PL.liensEnvoi(db, Number(b.boutique), b.jeton, Number(b.partie), b.fichiers) : await PL.partie(db, Number(b.boutique), b.jeton, b);
        return json(res, r.code, r);
      }
      if (!okId(b.video) || !okLangue(b.langue) || typeof b.jeton !== 'string') return json(res, 400, { erreur: 'demande invalide' });
      if (b.op === 'televerser') { const r = await F.liensEnvoi(db, Number(b.video), b.langue, b.jeton, b.fichiers); return json(res, r.code, r); }
      if (b.op === 'fini') { const r = await F.fin(db, Number(b.video), b.langue, b.jeton, b); return json(res, r.code, r); }
      if (b.op === 'montage_televerser') { const r = await FC.liensEnvoi(db, Number(b.video), b.langue, b.jeton, b.fichiers); return json(res, r.code, r); }
      if (b.op === 'montage_fini') { const r = await FC.fin(db, Number(b.video), b.langue, b.jeton, b); return json(res, r.code, r); }
      return json(res, 400, { erreur: 'opération inconnue' });
    }
    return json(res, 405, { erreur: 'méthode non autorisée' });
  } catch (e) {
    return json(res, 500, { erreur: String(e.message || e).slice(0, 300) });
  }
};
