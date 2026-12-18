// La feuille de style de la vitrine : une seule pour toutes les boutiques. Les couleurs, les polices et les formes
// viennent des variables posées par la direction artistique (lib/comptoir/directions.js) ; les classes sur <html>
// (d-*, h-*, m-*, x-*, e-*) règlent ce qui change d'une direction à l'autre. Chaque mouvement a une raison : montrer
// le produit, guider vers le bouton d'achat, confirmer un geste. Tout se coupe avec « réduire les animations ».
'use strict';

const CSS = String.raw`
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:84px}
body{margin:0;background:var(--fond);color:var(--encre);font:400 16px/1.6 var(--f-texte);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;overflow-x:clip}
img{display:block;max-width:100%;height:auto}
a{color:inherit}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid var(--accent-texte);outline-offset:3px;border-radius:4px}
::selection{background:var(--accent-doux);color:var(--encre)}
[hidden]{display:none!important}
.sauter{position:absolute;left:-9999px;top:8px;z-index:100;background:var(--encre);color:var(--fond);padding:10px 14px;border-radius:8px}
.sauter:focus{left:8px}
.ic{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.cadre{width:100%;max-width:1240px;margin:0 auto;padding-inline:clamp(18px,4vw,40px)}
.section{padding-block:clamp(56px,8vw,112px)}
.titre,.boite-titre,.ouverture-titre,.manifeste p,.marque-nom,.page h1{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);line-height:var(--t-haut);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);margin:0;text-wrap:balance}
.titre{font-size:clamp(30px,4.6vw,58px)}
.sous{color:var(--doux);font-size:clamp(16px,1.6vw,18.5px);max-width:58ch;margin:16px 0 0;text-wrap:pretty}
.entete{max-width:760px;margin-bottom:clamp(36px,5vw,64px)}
.entete.centre{margin-inline:auto;text-align:center}
.entete.centre .sous{margin-inline:auto}
.etiquette{display:inline-flex;align-items:center;gap:8px;margin:0 0 14px;font-size:13px;font-weight:600;color:var(--accent-texte)}
.e-capitales .etiquette{text-transform:uppercase;letter-spacing:.14em;font-size:12px}
.e-espacees .etiquette{text-transform:uppercase;letter-spacing:.32em;font-size:11px;font-weight:500;color:var(--doux)}
.e-numeros .etiquette{text-transform:uppercase;letter-spacing:.12em;font-size:12px;color:var(--doux)}
.e-numeros .etiquette[data-n]::before{content:attr(data-n);font-family:var(--f-titre);font-size:15px;color:var(--accent-texte);letter-spacing:0}
.caps .titre,.caps .boite-titre{letter-spacing:var(--t-inter)}

/* bandeau d'annonce */
.annonce{background:var(--encre);color:var(--fond);font-size:13px;font-weight:500;overflow:hidden;white-space:nowrap}
.annonce-piste{display:flex;justify-content:center;gap:28px;padding:9px 16px}
.annonce-piste span{display:inline-flex;align-items:center;gap:8px}
.annonce-piste .ic{width:16px;height:16px}
.annonce-piste span+span::before{content:"";width:4px;height:4px;border-radius:50%;background:currentColor;opacity:.45;margin-right:20px}
@media (min-width:761px){.annonce .double{display:none}}
@media (max-width:760px){.annonce-piste{justify-content:flex-start;width:max-content;animation:defile 26s linear infinite;gap:22px}.annonce-piste span+span::before{margin-right:14px}}
.sombre .annonce{background:var(--surface);color:var(--encre);border-bottom:1px solid var(--ligne)}
.test{background:repeating-linear-gradient(-45deg,#ffd84d 0 14px,#ffcf1f 14px 28px);color:#1a1400;font-size:13px;font-weight:700;text-align:center;padding:7px 12px}

/* en-tête */
.tete{position:sticky;top:0;z-index:40;background:color-mix(in srgb,var(--fond) 86%,transparent);backdrop-filter:saturate(160%) blur(14px);-webkit-backdrop-filter:saturate(160%) blur(14px);border-bottom:1px solid transparent;transition:border-color .3s,box-shadow .3s}
.tete.colle{border-bottom-color:var(--ligne);box-shadow:0 10px 30px -24px rgba(0,0,0,.35)}
.tete-in{display:flex;align-items:center;gap:24px;height:66px}
.marque-nom{font-size:clamp(20px,2.2vw,25px);text-decoration:none;line-height:1;white-space:nowrap}
.nav{display:flex;gap:26px;margin-left:auto;font-size:14.5px}
.nav a{text-decoration:none;color:var(--doux);transition:color .2s}
.nav a:hover{color:var(--encre)}
.bouton-panier{position:relative;display:inline-grid;place-items:center;width:44px;height:44px;border-radius:50%;border:1px solid var(--ligne);background:transparent;transition:background .2s,transform .2s}
.bouton-panier:hover{background:var(--surface)}
.bouton-panier .ic{width:21px;height:21px}
.compte{position:absolute;top:-3px;right:-3px;min-width:19px;height:19px;padding:0 5px;border-radius:99px;background:var(--btn);color:var(--sur-btn);font-size:11px;font-weight:700;display:grid;place-items:center;transform:scale(0);transition:transform .35s cubic-bezier(.34,1.56,.64,1)}
.compte.plein{transform:scale(1)}
.bouton-panier.secoue{animation:secoue .5s}
@keyframes secoue{30%{transform:rotate(-10deg) scale(1.08)}60%{transform:rotate(8deg)}}
@media (max-width:860px){.nav{display:none}.tete-in{justify-content:space-between}}

/* ouvertures (héros immersif et éditorial) */
.ouverture{position:relative;min-height:min(84vh,820px);display:grid;align-items:end;color:#fff;overflow:hidden;isolation:isolate}
.ouverture-image{position:absolute;inset:0;z-index:-2}
.ouverture-image img{width:100%;height:100%;object-fit:cover;transform:scale(1.06);animation:approche 2.4s cubic-bezier(.2,.7,.2,1) forwards}
@keyframes approche{to{transform:none}}
.ouverture::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(180deg,rgba(0,0,0,.05) 30%,rgba(0,0,0,.62))}
.ouverture .cadre{padding-block:clamp(48px,8vw,96px)}
.ouverture-titre{font-size:clamp(40px,7.4vw,104px);max-width:14ch}
.ouverture-texte{max-width:46ch;font-size:clamp(16px,1.7vw,19px);margin:20px 0 28px;opacity:.92}
.ouverture .etiquette{color:#fff;opacity:.9}
.h-editorial .ouverture{min-height:0;color:var(--encre);align-items:start}
.h-editorial .ouverture::after,.h-editorial .ouverture-image{display:none}
.h-editorial .ouverture .cadre{padding-block:clamp(36px,5.5vw,80px) clamp(8px,1.5vw,20px)}
.h-editorial .ouverture-titre{max-width:17ch;font-size:clamp(40px,6.2vw,96px)}
.h-editorial .ouverture-texte{margin-bottom:0}
.h-editorial .ouverture-texte{color:var(--doux);opacity:1}
.h-editorial .ouverture .etiquette{color:var(--accent-texte);opacity:1}
.defiler{display:inline-flex;align-items:center;gap:10px;color:inherit;text-decoration:none;font-weight:600;font-size:15px}
.defiler .ic{transition:transform .3s}
.defiler:hover .ic{transform:translateY(3px)}

/* l'achat : la galerie et la boîte d'achat */
.achat{padding-block:clamp(22px,3.5vw,48px) clamp(56px,8vw,104px)}
.achat-grille{display:grid;grid-template-columns:minmax(0,1.12fr) minmax(0,1fr);gap:clamp(28px,4.4vw,72px);align-items:start}
@media (max-width:900px){.achat-grille{grid-template-columns:1fr;gap:22px}}
.galerie{position:sticky;top:86px;min-width:0}
@media (max-width:900px){.galerie{position:relative;top:0;margin-inline:calc(-1 * clamp(18px,4vw,40px))}}
.galerie-piste{display:grid;grid-auto-flow:column;grid-auto-columns:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;border-radius:var(--r-img);background:var(--surface)}
.galerie-piste::-webkit-scrollbar{display:none}
@media (max-width:900px){.galerie-piste{border-radius:0}}
.vue{margin:0;scroll-snap-align:center;aspect-ratio:1/1;position:relative;overflow:hidden;background:var(--surface)}
.vue img{width:100%;height:100%;object-fit:cover}
.vue-3d .ouvrir-3d{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;padding:11px 18px;border:0;border-radius:999px;background:rgba(255,255,255,.94);color:#14161b;font:600 15px/1 var(--f-texte,system-ui);box-shadow:0 6px 24px rgba(0,0,0,.14);cursor:pointer}
.vue-3d .ouvrir-3d:hover{background:#fff}.vue-3d .ouvrir-3d.charge{opacity:.7;cursor:progress}
.voile-3d{position:fixed;inset:0;z-index:90;display:grid;place-items:center;background:rgba(236,236,239,.97);animation:apparait-3d .2s ease-out}
@keyframes apparait-3d{from{opacity:0}to{opacity:1}}
.voile-3d model-viewer{width:min(92vw,1100px);height:min(86vh,820px);--poster-color:transparent}
@media (max-width:900px){.voile-3d model-viewer{width:100vw;height:100dvh}}
.fermer-3d{position:absolute;top:max(14px,env(safe-area-inset-top));right:14px;width:46px;height:46px;border-radius:999px;border:0;background:#fff;color:#14161b;font:400 30px/1 system-ui;box-shadow:0 4px 18px rgba(0,0,0,.14);cursor:pointer}
.sans-defil,.sans-defil body{overflow:hidden}
.vignette-3d{position:relative}.vignette-3d span{position:absolute;inset:auto 4px 4px auto;padding:2px 6px;border-radius:6px;background:rgba(20,22,27,.82);color:#fff;font:700 10px/1.2 system-ui;letter-spacing:.04em}
.vue.packshot img{object-fit:contain;padding:7%}
.clair .vue.packshot img,.clair .detail-image.packshot img,.clair .final-image.packshot img{mix-blend-mode:multiply}
.sombre .vue.packshot,.sombre .detail-image.packshot,.sombre .final-image.packshot{background:#eef0f4}
.arche .galerie-piste,.arche .detail-image{border-radius:999px 999px var(--r-img) var(--r-img)}
@media (max-width:900px){.arche .galerie-piste{border-radius:0}}
.galerie-vignettes{display:flex;gap:10px;margin-top:12px;overflow-x:auto;scrollbar-width:none;padding:2px}
.vignette{flex:none;width:72px;height:72px;padding:0;border:1px solid var(--ligne);border-radius:calc(var(--r-img) * .5);overflow:hidden;background:var(--surface);opacity:.62;transition:opacity .2s,border-color .2s,transform .2s}
.vignette img{width:100%;height:100%;object-fit:cover}
.vignette.packshot img{object-fit:contain;padding:8%}
.clair .vignette.packshot img{mix-blend-mode:multiply}
.vignette[aria-current="true"]{opacity:1;border-color:var(--encre)}
.vignette:hover{opacity:1;transform:translateY(-1px)}
.galerie-points{display:none;justify-content:center;gap:7px;margin-top:12px}
.galerie-points span{width:7px;height:7px;border-radius:9px;background:var(--encre);opacity:.2;transition:width .3s,opacity .3s}
.galerie-points span.actif{width:22px;opacity:.85}
@media (max-width:900px){.galerie-vignettes{display:none}.galerie-points{display:flex}}
.boite{min-width:0}
.boite-titre{font-size:clamp(30px,3.6vw,48px);margin-top:2px}
.boite-accroche{font-size:clamp(16.5px,1.6vw,18.5px);color:var(--doux);margin:14px 0 0;max-width:46ch;text-wrap:pretty}
.prix{display:flex;align-items:baseline;flex-wrap:wrap;gap:6px 14px;margin:22px 0 0}
.prix-actuel{font-size:clamp(26px,2.6vw,32px);font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.prix-detail{font-size:14px;color:var(--doux)}
.prix-eco{font-size:13px;font-weight:700;color:var(--sur-btn);background:var(--btn);padding:3px 9px;border-radius:99px}
.puces{list-style:none;padding:0;margin:22px 0 0;display:grid;gap:10px}
.puces li{display:flex;gap:11px;align-items:flex-start;font-size:15.5px}
.puces .ic{width:19px;height:19px;margin-top:3px;color:var(--accent-texte);stroke-width:2.2}
.choix{margin-top:26px;display:grid;gap:22px}
.groupe{border:0;margin:0;padding:0;min-width:0}
.groupe legend{padding:0;margin-bottom:11px;font-size:14px;color:var(--doux)}
.groupe legend b{color:var(--encre);font-weight:600}
.pastilles{display:flex;flex-wrap:wrap;gap:9px}
.pastille{position:relative}
.pastille input{position:absolute;opacity:0;pointer-events:none}
.pastille span{display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:9px 17px;border:1px solid var(--ligne);border-radius:var(--r-btn);background:var(--fond);font-size:15px;font-weight:500;transition:border-color .2s,background .2s,box-shadow .2s}
.pastille .teinte{width:20px;height:20px;border-radius:50%;border:1px solid rgba(0,0,0,.18);box-shadow:inset 0 0 0 2px rgba(255,255,255,.5)}
.pastille input:checked+span{border-color:var(--encre);box-shadow:inset 0 0 0 1px var(--encre)}
.pastille input:focus-visible+span{outline:2px solid var(--accent-texte);outline-offset:2px}
.pastille span:hover{border-color:color-mix(in srgb,var(--encre) 40%,transparent)}
.lots{display:grid;gap:10px}
.lot{position:relative;display:block}
.lot input{position:absolute;opacity:0;pointer-events:none}
.lot-carte{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:14px;padding:15px 18px;border:1px solid var(--ligne);border-radius:var(--r);background:var(--fond);transition:border-color .2s,background .25s,box-shadow .25s,transform .25s}
.lot-rond{width:20px;height:20px;border-radius:50%;border:1.5px solid color-mix(in srgb,var(--encre) 35%,transparent);display:grid;place-items:center;transition:border-color .2s}
.lot-rond::after{content:"";width:10px;height:10px;border-radius:50%;background:var(--btn);transform:scale(0);transition:transform .3s cubic-bezier(.34,1.56,.64,1)}
.lot-nom{font-weight:600;font-size:15.5px;line-height:1.3}
.lot-nom small{display:block;font-weight:400;font-size:13px;color:var(--doux);margin-top:2px}
.lot-prix{text-align:right;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.25}
.lot-prix s{display:block;font-weight:400;font-size:13px;color:var(--doux)}
.lot-etiquette{position:absolute;top:-10px;right:16px;font-size:11.5px;font-weight:700;padding:3px 10px;border-radius:99px;background:var(--encre);color:var(--fond);letter-spacing:.01em}
.lot input:checked+.lot-carte{border-color:var(--encre);background:var(--accent-doux);box-shadow:inset 0 0 0 1px var(--encre)}
.lot input:checked+.lot-carte .lot-rond{border-color:var(--encre)}
.lot input:checked+.lot-carte .lot-rond::after{transform:scale(1)}
.lot input:focus-visible+.lot-carte{outline:2px solid var(--accent-texte);outline-offset:2px}
.quantite{display:inline-flex;align-items:center;border:1px solid var(--ligne);border-radius:var(--r-btn);height:48px}
.quantite button{width:46px;height:100%;border:0;background:none;display:grid;place-items:center}
.quantite output{min-width:34px;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.actions{display:grid;gap:10px}
.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:56px;padding:0 26px;border-radius:var(--r-btn);border:1px solid transparent;font-weight:650;font-size:16.5px;letter-spacing:.005em;text-decoration:none;cursor:pointer;transition:transform .2s,box-shadow .25s,background .25s,filter .2s;-webkit-tap-highlight-color:transparent}
.btn-principal{background:var(--btn);color:var(--sur-btn);box-shadow:0 14px 30px -18px color-mix(in srgb,var(--btn) 90%,#000)}
.btn-principal:hover{transform:translateY(-1px);box-shadow:0 20px 38px -18px color-mix(in srgb,var(--btn) 90%,#000);filter:saturate(1.08)}
.btn-principal:active{transform:translateY(0) scale(.985)}
.btn-second{background:transparent;color:var(--encre);border-color:color-mix(in srgb,var(--encre) 25%,transparent)}
.btn-second:hover{border-color:var(--encre)}
.btn[disabled]{opacity:.55;cursor:not-allowed;transform:none;filter:none}
.btn .ok{display:none}
.btn.ajoute .txt{display:none}
.btn.ajoute .ok{display:inline-flex;align-items:center;gap:8px;animation:pop .45s cubic-bezier(.34,1.56,.64,1)}
@keyframes pop{0%{transform:scale(.6);opacity:0}100%{transform:none;opacity:1}}
.btn.charge{color:transparent}
.btn.charge::after{content:"";position:absolute;width:20px;height:20px;border-radius:50%;border:2.5px solid var(--sur-btn);border-right-color:transparent;animation:tourne .7s linear infinite}
@keyframes tourne{to{transform:rotate(360deg)}}
.bientot{font-size:14px;color:var(--doux);text-align:center}
.livraison-estimee{display:flex;gap:11px;align-items:flex-start;margin:20px 0 0;padding:14px 16px;border-radius:var(--r);background:var(--surface);font-size:14.5px}
.livraison-estimee .ic{color:var(--accent-texte);margin-top:1px}
.confiance{list-style:none;padding:0;margin:18px 0 0;display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
.confiance li{display:flex;flex-direction:column;align-items:center;text-align:center;gap:7px;font-size:12.5px;line-height:1.35;color:var(--doux);padding:12px 6px;border:1px solid var(--ligne);border-radius:var(--r)}
.confiance .ic{color:var(--encre);width:22px;height:22px}
.moyens{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px;justify-content:center}
.moyens span{font-size:11.5px;font-weight:600;padding:4px 9px;border-radius:6px;border:1px solid var(--ligne);color:var(--doux);letter-spacing:.02em}
.plis{margin-top:26px;border-top:1px solid var(--ligne)}
.pli{border-bottom:1px solid var(--ligne)}
.pli summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 2px;font-weight:600;cursor:pointer}
.pli summary::-webkit-details-marker{display:none}
.pli summary .ic{transition:transform .35s cubic-bezier(.2,.7,.2,1)}
.pli[open] summary .ic{transform:rotate(180deg)}
.pli-corps{padding:0 2px 20px;color:var(--doux);font-size:15px}
.pli-corps p{margin:0 0 10px}
.specs{display:grid;grid-template-columns:auto 1fr;gap:8px 20px;margin:0}
.specs dt{color:var(--doux)}
.specs dd{margin:0;color:var(--encre);font-weight:500}
@supports (interpolate-size:allow-keywords){:root{interpolate-size:allow-keywords}details::details-content{height:0;overflow:clip;transition:height .4s cubic-bezier(.2,.7,.2,1),content-visibility .4s allow-discrete}details[open]::details-content{height:auto}}

/* bande de réassurance qui défile */
.defilant{border-block:1px solid var(--ligne);overflow:hidden;padding-block:18px}
.defilant-piste{display:flex;width:max-content;gap:46px;animation:defile 38s linear infinite}
.defilant:hover .defilant-piste{animation-play-state:paused}
.defilant-piste span{display:inline-flex;align-items:center;gap:12px;font-family:var(--f-titre);font-weight:var(--t-poids);text-transform:var(--t-casse);letter-spacing:var(--t-inter);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);font-size:clamp(18px,2vw,24px);white-space:nowrap;letter-spacing:calc(var(--t-inter) * .4)}
.defilant-piste .ic{color:var(--accent-texte);width:22px;height:22px}
@keyframes defile{to{transform:translateX(-50%)}}

/* bénéfices */
.benefices-grille{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:clamp(14px,2vw,22px)}
.benefice{padding:clamp(22px,2.6vw,32px);border-radius:var(--r);background:var(--surface);transition:transform .35s cubic-bezier(.2,.7,.2,1)}
.benefice:hover{transform:translateY(-4px)}
.benefice-ic{width:52px;height:52px;border-radius:calc(var(--r) * .8);display:grid;place-items:center;background:var(--fond);color:var(--accent-texte);margin-bottom:22px}
.benefice-ic .ic{width:26px;height:26px}
.benefice h3{font-size:19px;line-height:1.3;margin:0 0 8px;letter-spacing:-.01em}
.benefice p{margin:0;color:var(--doux);font-size:15.5px}

/* les détails, image et texte en alternance */
.details{display:grid;gap:clamp(56px,8vw,112px)}
.detail{display:grid;grid-template-columns:1fr 1fr;gap:clamp(28px,5vw,84px);align-items:center}
.detail:nth-child(even) .detail-image{order:2}
@media (max-width:820px){.detail{grid-template-columns:1fr}.detail:nth-child(even) .detail-image{order:0}}
.detail-image{border-radius:var(--r-img);overflow:hidden;aspect-ratio:4/5;background:var(--surface);margin:0}
.detail-image img{width:100%;height:100%;object-fit:cover}
.detail-image.packshot img{object-fit:contain;padding:9%}
.detail-texte .titre{font-size:clamp(28px,3.6vw,46px)}
.detail-texte p{color:var(--doux);font-size:clamp(16px,1.5vw,18px);margin:18px 0 0;max-width:48ch}
.detail-num{display:block;font-family:var(--f-titre);font-size:15px;color:var(--accent-texte);margin-bottom:16px;letter-spacing:.04em}

/* avec ou sans */
.comparaison{display:grid;grid-template-columns:1fr 1fr;gap:clamp(12px,2vw,20px)}
@media (max-width:720px){.comparaison{grid-template-columns:1fr}}
.colonne{padding:clamp(24px,3vw,36px);border-radius:var(--r)}
.colonne h3{font-size:14px;text-transform:uppercase;letter-spacing:.12em;margin:0 0 20px}
.colonne ul{list-style:none;padding:0;margin:0;display:grid;gap:15px}
.colonne li{display:flex;gap:12px;font-size:16px;align-items:flex-start}
.colonne li .ic{margin-top:2px;stroke-width:2.2}
.colonne.sans{background:var(--surface);color:var(--doux)}
.colonne.sans .ic{opacity:.7}
.colonne.avec{background:var(--bande);color:var(--sur-bande)}

/* les étapes */
.etapes{display:grid;grid-template-columns:repeat(3,1fr);gap:clamp(20px,3vw,40px);position:relative;counter-reset:etape}
@media (max-width:820px){.etapes{grid-template-columns:1fr}}
.etapes::before{content:"";position:absolute;left:0;right:0;top:27px;height:2px;background:var(--ligne)}
.etapes::after{content:"";position:absolute;left:0;top:27px;height:2px;width:0;background:var(--accent);transition:width 1.6s cubic-bezier(.2,.7,.2,1) .2s}
.etapes.vu::after{width:100%}
@media (max-width:820px){.etapes::before,.etapes::after{display:none}}
.etape{position:relative}
.etape-n{width:56px;height:56px;border-radius:50%;display:grid;place-items:center;background:var(--fond);border:2px solid var(--accent);font-family:var(--f-titre);font-size:20px;font-weight:var(--t-poids);position:relative;z-index:1;margin-bottom:22px}
.etape h3{font-size:19px;margin:0 0 8px}
.etape p{margin:0;color:var(--doux)}

/* le manifeste */
.manifeste{background:var(--bande);color:var(--sur-bande);text-align:center;overflow:hidden}
.manifeste p{font-size:clamp(30px,5.6vw,76px);max-width:20ch;margin:0 auto}
.manifeste .signature{display:block;margin-top:26px;font:600 14px/1 var(--f-texte);letter-spacing:.14em;text-transform:uppercase;opacity:.75}

/* la FAQ */
.faq{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.4fr);gap:clamp(28px,6vw,96px);align-items:start}
@media (max-width:860px){.faq{grid-template-columns:1fr}}
.faq .entete{position:sticky;top:100px;margin:0}
@media (max-width:860px){.faq .entete{position:static}}
.faq-liste{border-top:1px solid var(--ligne)}
.faq-liste .pli summary{font-size:17px;padding:22px 2px}
.faq-liste .pli-corps{font-size:16px}
.faq-contact{margin-top:26px;font-size:15px;color:var(--doux)}
.faq-contact a{color:var(--accent-texte);font-weight:600}

/* garantie et appel final */
.final{display:grid;grid-template-columns:1fr 1fr;gap:clamp(28px,5vw,80px);align-items:center;padding:clamp(24px,4vw,56px);border-radius:calc(var(--r) * 1.4);background:var(--surface)}
@media (max-width:820px){.final{grid-template-columns:1fr}}
.final-image{border-radius:var(--r-img);overflow:hidden;aspect-ratio:1/1;background:var(--fond);margin:0}
.final-image img{width:100%;height:100%;object-fit:cover}
.final-image.packshot img{object-fit:contain;padding:9%}
.sceau{display:inline-flex;align-items:center;gap:14px;margin-bottom:22px}
.sceau-chiffre{width:74px;height:74px;border-radius:50%;display:grid;place-items:center;background:var(--btn);color:var(--sur-btn);font-family:var(--f-titre);font-size:26px;font-weight:var(--t-poids);line-height:1;text-align:center}
.sceau-chiffre small{display:block;font:600 10px/1 var(--f-texte);letter-spacing:.08em;text-transform:uppercase;margin-top:3px}
.final .titre{font-size:clamp(28px,3.4vw,46px)}
.final p{color:var(--doux)}
.final .btn{margin-top:26px}
.final .prix-actuel{color:var(--encre)}

/* pied de page */
.pied{background:var(--encre);color:var(--fond);padding-block:clamp(48px,6vw,80px) 28px}
.pied a{text-decoration:none;opacity:.78;transition:opacity .2s}
.pied a:hover{opacity:1}
.pied-grille{display:grid;grid-template-columns:1.4fr 1fr 1fr 1fr;gap:32px}
@media (max-width:860px){.pied-grille{grid-template-columns:1fr 1fr}}
.pied .marque-nom{font-size:30px;display:block;margin-bottom:12px}
.pied p{margin:0;opacity:.7;font-size:14.5px;max-width:34ch}
.pied h4{font-size:12px;text-transform:uppercase;letter-spacing:.14em;margin:6px 0 14px;opacity:.55;font-weight:600}
.pied ul{list-style:none;padding:0;margin:0;display:grid;gap:9px;font-size:14.5px}
.pied-bas{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;margin-top:44px;padding-top:22px;border-top:1px solid color-mix(in srgb,var(--fond) 16%,transparent);font-size:12.5px;opacity:.6}

/* le panier */
.panier{position:fixed;inset:0;z-index:80}
.panier-voile{position:absolute;inset:0;background:rgba(10,10,12,.42);opacity:0;transition:opacity .35s}
.panier.ouvert .panier-voile{opacity:1}
.panier-tiroir{position:absolute;top:0;right:0;bottom:0;width:min(440px,100%);background:var(--fond);color:var(--encre);display:flex;flex-direction:column;transform:translateX(102%);transition:transform .42s cubic-bezier(.2,.75,.2,1);box-shadow:-30px 0 80px -40px rgba(0,0,0,.45)}
.panier.ouvert .panier-tiroir{transform:none}
.panier-tete{display:flex;align-items:center;justify-content:space-between;padding:20px 22px;border-bottom:1px solid var(--ligne)}
.panier-tete h2{margin:0;font-size:18px}
.panier-tete button{width:40px;height:40px;border-radius:50%;border:0;background:var(--surface);display:grid;place-items:center}
.progression{padding:14px 22px 0;font-size:13.5px;color:var(--doux)}
.progression-barre{height:6px;border-radius:9px;background:var(--surface);margin-top:9px;overflow:hidden}
.progression-barre i{display:block;height:100%;width:0;background:var(--accent);border-radius:9px;transition:width .5s cubic-bezier(.2,.7,.2,1)}
.panier-lignes{list-style:none;margin:0;padding:8px 22px;overflow-y:auto;flex:1}
.ligne{display:grid;grid-template-columns:76px 1fr auto;gap:14px;padding:16px 0;border-bottom:1px solid var(--ligne);align-items:center;animation:entre .4s cubic-bezier(.2,.7,.2,1)}
@keyframes entre{from{opacity:0;transform:translateX(16px)}}
.ligne img{width:76px;height:76px;object-fit:cover;border-radius:calc(var(--r-img) * .45);background:var(--surface)}
.ligne-nom{font-weight:600;font-size:15px;line-height:1.3}
.ligne-detail{font-size:13px;color:var(--doux);margin-top:3px}
.ligne-actions{display:flex;align-items:center;gap:10px;margin-top:9px}
.ligne .quantite{height:36px}
.ligne .quantite button{width:34px}
.ligne-retirer{border:0;background:none;font-size:13px;color:var(--doux);text-decoration:underline;text-underline-offset:3px;padding:4px}
.ligne-prix{font-weight:700;font-variant-numeric:tabular-nums;align-self:start}
.panier-vide{flex:1;display:grid;place-content:center;text-align:center;gap:14px;padding:30px;color:var(--doux)}
.panier-pied{padding:18px 22px calc(18px + env(safe-area-inset-bottom));border-top:1px solid var(--ligne);display:grid;gap:12px}
.panier-total{display:flex;justify-content:space-between;font-size:17px;font-weight:700}
.panier-note,.panier-cgv{font-size:13px;color:var(--doux);margin:0}
.panier-cgv a{color:var(--encre)}
.panier-securite{display:flex;align-items:center;justify-content:center;gap:7px;font-size:12.5px;color:var(--doux);margin:0}
.panier-securite .ic{width:15px;height:15px}
.panier-erreur{font-size:14px;color:#b4232a;background:#fde8e8;padding:10px 12px;border-radius:10px;margin:0}
.volant{position:fixed;z-index:90;border-radius:12px;object-fit:cover;pointer-events:none;box-shadow:0 18px 40px -16px rgba(0,0,0,.45)}

/* la barre d'achat qui suit */
.barre{position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:60;display:flex;align-items:center;gap:12px;padding:10px 10px 10px 12px;border-radius:calc(var(--r) + 4px);background:color-mix(in srgb,var(--fond) 92%,transparent);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid var(--ligne);box-shadow:0 22px 50px -24px rgba(0,0,0,.45);transform:translateY(140%);visibility:hidden;transition:transform .45s cubic-bezier(.2,.75,.2,1),visibility 0s linear .45s;max-width:640px;margin-inline:auto}
.barre.visible{transform:none;visibility:visible;transition:transform .45s cubic-bezier(.2,.75,.2,1),visibility 0s}
.barre img{width:46px;height:46px;border-radius:calc(var(--r-img) * .4);object-fit:cover;background:var(--surface)}
.barre-txt{flex:1;min-width:0;line-height:1.25}
.barre-txt b{display:block;font-size:14.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.barre-txt span{font-size:13.5px;color:var(--doux)}
.barre .btn{min-height:46px;padding:0 20px;font-size:15px}

/* pages (légal, merci, suivi, contact) */
.page{padding-block:clamp(48px,7vw,96px)}
.page .cadre{max-width:820px}
.page h1{font-size:clamp(34px,5vw,60px);margin-bottom:22px}
.page h2{font-size:21px;margin:40px 0 12px;letter-spacing:-.01em}
.page h3{font-size:17px;margin:26px 0 8px}
.page p,.page li{color:var(--doux);font-size:16px}
.page strong{color:var(--encre)}
.page a{color:var(--accent-texte)}
.encadre{padding:20px 22px;border-radius:var(--r);background:var(--surface);margin:22px 0}
.encadre p{margin:0 0 10px}
.encadre p:last-child{margin:0}
.formulaire{display:grid;gap:16px;margin-top:28px}
.champ{display:grid;gap:7px}
.champ label{font-size:14px;font-weight:600}
.champ input,.champ textarea,.champ select{min-height:50px;padding:12px 15px;border-radius:calc(var(--r) * .7);border:1px solid color-mix(in srgb,var(--encre) 22%,transparent);background:var(--fond);font-size:16px;transition:border-color .2s,box-shadow .2s}
.champ textarea{min-height:150px;resize:vertical}
.champ input:focus,.champ textarea:focus{outline:0;border-color:var(--encre);box-shadow:0 0 0 3px var(--accent-doux)}
.champ .aide{font-size:13px;color:var(--doux)}
.deux .champ{align-content:start}
.champ textarea.court{min-height:96px}
.actions-ligne{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}
.deux{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:600px){.deux{grid-template-columns:1fr}}
.message{padding:14px 16px;border-radius:12px;font-size:15px}
.message.ok{background:#e4f6ec;color:#0f5f3a}
.message.ko{background:#fde8e8;color:#9c1d24}
.frise{list-style:none;padding:0;margin:28px 0 0;display:grid;gap:0}
.frise li{display:grid;grid-template-columns:28px 1fr;gap:14px;padding-bottom:22px;position:relative;color:var(--doux)}
.frise li::before{content:"";width:14px;height:14px;border-radius:50%;margin:5px 0 0 7px;background:var(--fond);border:2px solid var(--ligne);z-index:1}
.frise li::after{content:"";position:absolute;left:13px;top:20px;bottom:0;width:2px;background:var(--ligne)}
.frise li:last-child::after{display:none}
.frise li.fait{color:var(--encre)}
.frise li.fait::before{background:var(--accent);border-color:var(--accent)}
.recap{border:1px solid var(--ligne);border-radius:var(--r);padding:6px 20px;margin-top:24px}
.recap .ligne{grid-template-columns:60px 1fr auto;animation:none}
.recap .ligne:last-child{border-bottom:0}
.recap .ligne img{width:60px;height:60px}
.grand-check{width:72px;height:72px;border-radius:50%;display:grid;place-items:center;background:var(--btn);color:var(--sur-btn);margin-bottom:26px;animation:pop .6s cubic-bezier(.34,1.56,.64,1)}
.grand-check .ic{width:34px;height:34px;stroke-width:2.4}

/* textures et particularités des directions */
.x-grain body::before{content:"";position:fixed;inset:0;z-index:200;pointer-events:none;opacity:.07;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 .55 0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E");mix-blend-mode:multiply}
.x-lueur .achat,.x-lueur .ouverture{background:radial-gradient(60% 50% at 30% 10%,color-mix(in srgb,var(--accent) 22%,transparent),transparent 70%)}
.x-lueur .galerie-piste{box-shadow:0 40px 120px -50px color-mix(in srgb,var(--accent) 70%,transparent)}
.sombre .benefice-ic{background:color-mix(in srgb,var(--accent) 16%,var(--surface))}
.borde .btn,.borde .lot-carte,.borde .benefice,.borde .colonne,.borde .galerie-piste,.borde .final,.borde .bouton-panier,.borde .pastille span,.borde .confiance li,.borde .livraison-estimee{border:var(--bord) solid var(--encre)}
.borde .btn-principal,.borde .benefice,.borde .lot input:checked+.lot-carte{box-shadow:4px 4px 0 var(--encre)}
.borde .btn-principal:hover{transform:translate(-2px,-2px);box-shadow:6px 6px 0 var(--encre)}
.borde .btn-principal:active{transform:translate(2px,2px);box-shadow:2px 2px 0 var(--encre)}
.d-pop .etiquette{background:var(--encre);color:var(--fond);padding:5px 12px;border-radius:99px;transform:rotate(-2deg)}
.d-brut .etiquette{background:var(--accent);color:#0a0a0a;padding:4px 9px}
.d-brut .manifeste{border-block:var(--bord) solid var(--encre)}
.d-luxe .titre,.d-luxe .boite-titre{font-weight:var(--t-poids)}
.d-luxe .section{padding-block:clamp(80px,11vw,150px)}
.d-luxe .btn{text-transform:uppercase;letter-spacing:.16em;font-size:13px;font-weight:500}
.d-luxe .benefice{background:transparent;border-top:1px solid var(--encre);border-radius:0;padding-inline:0}
.d-luxe .benefice-ic{background:transparent;width:auto;height:auto;justify-content:start;margin-bottom:16px}
.d-editorial .benefice{background:transparent;border-top:1px solid var(--encre);border-radius:0;padding-inline:0;counter-increment:ben}
.d-editorial .benefices-grille{counter-reset:ben}
.d-editorial .benefice-ic{display:none}
.d-editorial .benefice::before{content:counter(ben,decimal-leading-zero);display:block;font-family:var(--f-titre);font-size:42px;line-height:1;margin-bottom:18px;color:var(--accent-texte)}
.d-editorial .titre em,.d-luxe .titre em{font-style:italic}
.d-sport .titre,.d-sport .boite-titre{font-style:italic}
.d-sport .defilant{background:var(--encre);color:var(--fond);border:0}
.d-sport .defilant-piste .ic{color:var(--accent)}
.d-nocturne .benefice,.d-nocturne .final,.d-nocturne .livraison-estimee{border:1px solid var(--ligne)}
.d-douceur .benefice-ic{border-radius:50%}

/* mouvement */
.revele{opacity:0;transform:translateY(18px);transition:opacity .8s cubic-bezier(.2,.7,.2,1),transform .8s cubic-bezier(.2,.7,.2,1);transition-delay:calc(var(--i,0) * 80ms)}
.revele.vu{opacity:1;transform:none}
.m-vif .revele{transform:translateY(12px);transition-duration:.5s}
.m-net .revele{transform:translateY(8px);transition-duration:.4s}
.m-lent .revele{transform:translateY(26px);transition-duration:1.15s}
.m-rebond .revele{transform:translateY(22px) scale(.97);transition-timing-function:cubic-bezier(.34,1.56,.64,1);transition-duration:.75s}
.m-masque .titre.revele,.m-lent .titre.revele{opacity:1;transform:none;clip-path:inset(0 0 100% 0);transition:clip-path 1s cubic-bezier(.7,0,.2,1)}
.m-masque .titre.revele.vu,.m-lent .titre.revele.vu{clip-path:inset(0 0 -10% 0)}
.rideau{clip-path:inset(6% 6% 6% 6% round var(--r-img));transition:clip-path 1.1s cubic-bezier(.7,0,.2,1)}
.rideau img{transform:scale(1.12);transition:transform 1.6s cubic-bezier(.2,.7,.2,1)}
.rideau.vu{clip-path:inset(0 0 0 0 round var(--r-img))}
.rideau.vu img{transform:none}
.arche .rideau{clip-path:none}
.vue img{transition:opacity .45s}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;transition-delay:0s!important}
  .revele,.rideau,.rideau img,.titre.revele{opacity:1!important;transform:none!important;clip-path:none!important}
  .annonce-piste,.defilant-piste{animation:none!important}
}
/* le logo dessiné par l'équipe */
.marque-nom.a-logo{display:inline-flex;align-items:center}.logo-img{height:30px;width:auto;display:block}.tete.colle .logo-img{height:26px}
/* les guides : la section de la page produit, la liste, l'article */
.guides-grille{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:clamp(14px,2vw,22px)}
.guide-carte{display:flex;flex-direction:column;gap:10px;padding:clamp(20px,2.4vw,28px);border-radius:var(--r);background:var(--surface);color:var(--encre);text-decoration:none;border:var(--bord) solid var(--encre);transition:transform .35s cubic-bezier(.2,.7,.2,1),box-shadow .35s}
.guide-carte:hover{transform:translateY(-3px);box-shadow:0 18px 40px -24px rgba(0,0,0,.35)}.guide-carte h2,.guide-carte h3{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(19px,1.8vw,23px);line-height:1.15;margin:0;text-wrap:balance}
.guide-carte p{margin:0;color:var(--doux);font-size:15px}.guide-n{font-family:var(--f-titre);color:var(--accent-texte);font-size:14px}.guide-lire{margin-top:auto;display:inline-flex;align-items:center;gap:8px;font-weight:600;font-size:14px;color:var(--accent-texte)}.guide-lire svg{width:16px;height:16px}
.guides-liste{display:grid;gap:16px;margin-top:28px}
.fil{display:flex;gap:8px;flex-wrap:wrap;font-size:13px;color:var(--doux);margin-bottom:22px}.fil a{color:inherit}
.guide h1{margin-bottom:18px}.guide .chapo{font-size:clamp(18px,1.7vw,21px);line-height:1.55;color:var(--encre);margin:0 0 26px}
.guide h2{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(23px,2.4vw,30px);line-height:1.15;margin:44px 0 14px;text-wrap:balance}
.guide p,.guide li{font-size:17px;line-height:1.7}.guide ul{padding-left:22px}.guide li{margin:6px 0}
.sommaire{background:var(--surface);border-radius:var(--r);padding:18px 22px;margin:0 0 10px}.sommaire p{margin:0 0 8px;font-weight:600;font-size:14px}.sommaire ol{margin:0;padding-left:20px}.sommaire li{font-size:15px;margin:3px 0}.sommaire a{color:var(--encre)}
.guide-produit{display:grid;grid-template-columns:200px 1fr;gap:22px;align-items:center;margin:48px 0 10px;padding:22px;border-radius:var(--r);background:var(--surface)}
.guide-produit figure{margin:0;border-radius:var(--r-img);overflow:hidden;aspect-ratio:1;background:var(--fond)}.guide-produit img{width:100%;height:100%;object-fit:cover}.guide-produit .packshot img{object-fit:contain;padding:10px}
.guide-produit-titre{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:22px;line-height:1.15;margin:0 0 8px}.guide-produit .prix{margin:12px 0}
.guides-suite{margin-top:34px;display:grid;gap:8px}.guides-suite a{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border-top:1px solid var(--ligne);color:var(--encre);text-decoration:none;font-weight:600}.guides-suite svg{width:18px;height:18px;flex:none}
@media (max-width:640px){.guide-produit{grid-template-columns:1fr}.guide-produit figure{max-width:220px}}
/* une variante en rupture chez le fournisseur */
.pastille.epuise s{opacity:.6;text-decoration-thickness:1px}
.pastille.epuise .teinte{opacity:.45}
.pastille.epuise small{margin-left:2px;font-size:12px;color:var(--doux)}
.rupture{margin:2px 0 0;padding:14px;border-radius:12px;background:#fdf1d7;color:#6b4a00;font-size:15px}
.rupture>p{margin:0}
.retour{margin-top:12px;padding-top:12px;border-top:1px solid rgba(107,74,0,.18)}
.retour label{display:block;font-size:14px;font-weight:650;margin-bottom:8px}
.retour-ligne{display:flex;flex-wrap:wrap;gap:8px}
.retour-ligne input{flex:1 1 170px;min-width:0;min-height:48px;padding:10px 14px;border-radius:10px;border:1px solid rgba(107,74,0,.4);background:#fff;color:#1b1b1b;font-size:16px}
.retour-ligne input:focus{outline:0;border-color:#6b4a00;box-shadow:0 0 0 3px rgba(107,74,0,.22)}
.retour-ligne .btn{flex:0 0 auto;min-height:48px;padding:0 18px;font-size:15px;background:#6b4a00;color:#fff;border-color:transparent;box-shadow:none}
.retour-note{margin:8px 0 0;font-size:13px}
.retour .message{margin:10px 0 0}
/* les avis des clients */
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.etoiles{color:var(--accent-texte);letter-spacing:2px;font-size:15px;line-height:1;white-space:nowrap}
.etoiles .vides{color:color-mix(in srgb,var(--encre) 22%,transparent)}
.etoiles.grandes{font-size:22px}
.avis-resume{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:14px 0 0;color:var(--encre)}
.avis-resume b{font-size:18px}
.avis-resume span:last-child{color:var(--doux);font-size:15px}
.avis-liste{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:16px;margin-top:28px}
.page .avis-liste{grid-template-columns:1fr}
.avis-carte{padding:20px 22px;border-radius:var(--r);background:var(--surface);display:grid;gap:10px;align-content:start}
.avis-carte header{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.avis-carte header strong{color:var(--encre);font-size:15px}
.avis-verifie{display:inline-flex;align-items:center;gap:5px;font-size:13px;color:var(--doux)}
.avis-verifie svg{width:14px;height:14px;color:var(--accent-texte)}
.avis-carte .avis-texte{margin:0;color:var(--encre);font-size:16px;line-height:1.55;overflow-wrap:anywhere}
.avis-carte .avis-dates{margin:0;font-size:13px;color:var(--doux)}
.avis-reponse{padding:12px 14px;border-left:3px solid var(--accent);background:var(--fond);border-radius:0 calc(var(--r) * .5) calc(var(--r) * .5) 0;font-size:15px}
.avis-reponse b{color:var(--encre)}
.avis-reponse span{color:var(--doux);font-size:13px}
.avis-reponse p{margin:6px 0 0;color:var(--encre);overflow-wrap:anywhere}
.avis-regles{margin-top:22px;font-size:14px;color:var(--doux);max-width:70ch}
.avis-regles a{color:var(--accent-texte)}
.note-choix{border:0;padding:0;margin:0;display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.note-choix legend{float:left;width:100%;font-size:14px;font-weight:600;margin-bottom:8px;padding:0}
.note-choix label{position:relative;cursor:pointer;line-height:1;padding:4px}
.note-choix input{position:absolute;opacity:0;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.note-choix .e{font-size:34px;color:color-mix(in srgb,var(--encre) 22%,transparent);transition:color .15s}
.note-choix input:checked+.e,.note-choix label:has(~ label input:checked) .e{color:var(--accent-texte)}
.note-choix label:has(input:focus-visible){outline:2px solid var(--accent-texte);outline-offset:2px;border-radius:6px}
.case-ligne{display:flex;gap:10px;align-items:flex-start;font-size:15px;color:var(--encre);cursor:pointer}
.case-ligne input{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:var(--encre)}
@media print{.tete,.annonce,.barre,.panier,.defilant{display:none!important}}
`;

module.exports = { CSS };
