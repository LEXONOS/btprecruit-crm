// La feuille de style de la vitrine : une seule pour toutes les boutiques. Les couleurs, les polices et les formes
// viennent des variables posées par la direction artistique (lib/comptoir/directions.js) ; les classes sur <html>
// (d-*, sombre, borde, caps) règlent le peu qui change d'une direction à l'autre.
// Le parti pris : une boutique de marque, pas un modèle de boutique. Fond blanc, photos sur des tuiles neutres, une
// échelle typographique tenue, des filets plutôt que des cartes, une seule couleur d'accent pour les détails. Rien ne
// bouge tout seul : le mouvement répond à un geste (ouvrir, ajouter, déplier) et se coupe avec « réduire les animations ».
'use strict';

const CSS = String.raw`
*,*::before,*::after{box-sizing:border-box}
html{--ligne-forte:color-mix(in srgb,var(--encre) 22%,transparent);--marge:clamp(20px,4vw,48px);-webkit-text-size-adjust:100%;text-size-adjust:100%;scroll-behavior:smooth;scroll-padding-top:84px}
body{margin:0;background:var(--fond);color:var(--encre);font:400 16px/1.6 var(--f-texte);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;font-kerning:normal;overflow-x:clip}
img{display:block;max-width:100%;height:auto}
a{color:inherit;text-underline-offset:.2em;text-decoration-thickness:1px}
button,input,select,textarea{font:inherit;color:inherit}
button{cursor:pointer}
h1,h2,h3,p,figure,ol,ul{margin:0}
:focus-visible{outline:2px solid var(--encre);outline-offset:3px;border-radius:2px}
::selection{background:var(--accent-doux);color:var(--encre)}
[hidden]{display:none!important}
.sauter{position:absolute;left:-9999px;top:8px;z-index:100;background:var(--encre);color:var(--fond);padding:10px 14px;border-radius:6px}
.sauter:focus{left:8px}
.sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.ic{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round;flex:none}
.cadre{width:100%;max-width:1280px;margin:0 auto;padding-inline:var(--marge)}

/* la typographie : une voix de titre, une voix de texte, une échelle */
.titre,.titre-m,.titre-s,.boite-titre,.ouverture-titre,.marque-nom,.page h1,.guide h2,.guide-produit-titre{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);line-height:var(--t-haut);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);text-wrap:balance}
.titre{font-size:clamp(30px,3.4vw,46px);max-width:22ch}
.titre-m{font-size:clamp(26px,2.5vw,34px);line-height:1.12}
.titre-s{display:block;font-size:clamp(20px,1.7vw,23px);line-height:1.18}
.sous{color:var(--doux);font-size:clamp(16.5px,1.35vw,18px);line-height:1.55;max-width:54ch;margin-top:16px;text-wrap:pretty}
.entete{margin-bottom:clamp(36px,4.5vw,60px)}
.caps .titre{font-size:clamp(36px,4.2vw,58px)}
.caps .titre-m{font-size:clamp(30px,3vw,42px)}
.caps .titre-s{font-size:clamp(22px,2vw,28px)}

/* bandeau et en-tête */
.test{background:#fff4d6;color:#5a4300;font-size:13.5px;text-align:center;padding:8px 16px}
.annonce{background:var(--encre);color:var(--fond);font-size:13px;line-height:1.35}
.annonce-in{display:flex;justify-content:center;flex-wrap:wrap;gap:6px 40px;padding-block:9px}
.annonce span{display:inline-flex;align-items:center;gap:8px}
.annonce .ic{width:15px;height:15px;stroke-width:1.8}
@media (max-width:720px){.annonce .annonce-plus{display:none}}
.tete{position:sticky;top:0;z-index:50;background:var(--fond);border-bottom:1px solid var(--ligne)}
.tete-in{display:flex;align-items:center;justify-content:space-between;gap:24px;height:64px}
.marque-nom{font-size:25px;line-height:1;text-decoration:none;white-space:nowrap}
.marque-nom.a-logo{display:inline-flex;align-items:center}
.logo-img{height:28px;width:auto;display:block}
.nav{display:flex;gap:32px;margin:0 8px 0 auto;font-size:14.5px}
.nav a{text-decoration:none;color:var(--doux);transition:color .15s}
.nav a:hover{color:var(--encre)}
@media (max-width:860px){.nav{display:none}}
.bouton-panier{position:relative;width:44px;height:44px;margin-right:-10px;border:0;background:none;display:grid;place-items:center;border-radius:50%;transition:background-color .15s}
.bouton-panier:hover{background:var(--surface)}
.compte{position:absolute;top:3px;right:1px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--encre);color:var(--fond);font-size:11px;font-weight:600;line-height:18px;text-align:center;transform:scale(0);transition:transform .2s}
.compte.plein{transform:scale(1)}
.compte.secoue{animation:secoue .45s}
@keyframes secoue{30%{transform:scale(1.3)}60%{transform:scale(.92)}100%{transform:scale(1)}}

/* l'ouverture plein cadre (seulement avec une grande photo d'ambiance) */
.ouverture{position:relative;color:#fff}
.ouverture-image{height:min(78vh,760px);min-height:420px;overflow:hidden;background:var(--surface)}
.ouverture-image img{width:100%;height:100%;object-fit:cover}
.ouverture-image picture{display:block;width:100%;height:100%}
.ouverture-image::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.58),rgba(0,0,0,0) 58%)}
.ouverture-texte{position:absolute;left:0;right:0;bottom:clamp(28px,5vw,64px);z-index:1}
.ouverture-titre{font-size:clamp(34px,4.6vw,64px);max-width:16ch;color:#fff}
.ouverture-sous{margin-top:14px;max-width:46ch;font-size:clamp(16px,1.4vw,18px);color:rgba(255,255,255,.86)}

/* l'achat : la galerie et la boîte d'achat */
.achat{padding-block:clamp(16px,2.6vw,36px) clamp(72px,9vw,120px)}
.achat-grille{display:grid;grid-template-columns:minmax(0,7fr) minmax(0,5fr);gap:clamp(32px,5vw,80px);align-items:start}
@media (max-width:960px){.achat-grille{grid-template-columns:1fr;gap:24px}}
.galerie{position:sticky;top:84px;min-width:0}
@media (max-width:960px){.galerie{position:relative;top:0;margin-inline:calc(-1 * var(--marge))}}
.galerie-piste{display:grid;grid-auto-flow:column;grid-auto-columns:100%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;border-radius:var(--r-img);background:var(--surface)}
.galerie-piste::-webkit-scrollbar{display:none}
@media (max-width:960px){.galerie-piste{border-radius:0}}
.vue{scroll-snap-align:center;aspect-ratio:1/1;position:relative;overflow:hidden;background:var(--surface)}
.vue img{width:100%;height:100%;object-fit:cover}
.galerie-portrait .vue{aspect-ratio:4/5}
.galerie-note{margin-top:10px;font-size:12.5px;line-height:1.45;color:var(--doux)}
@media (max-width:960px){.galerie-note{padding-inline:var(--marge)}}
.vue.packshot img,.vignette.packshot img,.detail-image.packshot img,.final-image.packshot img{object-fit:contain;padding:8%}
.packshot img{mix-blend-mode:multiply}
.clair .vue img,.clair .vignette img,.clair .detail-image img,.clair .final-image img{mix-blend-mode:multiply}
.sombre .vue.packshot,.sombre .detail-image.packshot,.sombre .final-image.packshot,.sombre .vignette.packshot{background:#eef0f3}
.galerie-vignettes{display:flex;gap:8px;margin-top:12px;overflow-x:auto;scrollbar-width:none;padding:1px}
.vignette{flex:none;width:68px;height:68px;padding:0;border:1px solid transparent;border-radius:calc(var(--r-img) * .6);overflow:hidden;background:var(--surface);transition:border-color .15s}
.vignette img{width:100%;height:100%;object-fit:cover}
.vignette.packshot img{padding:8%}
.vignette:hover{border-color:var(--ligne-forte)}
.vignette[aria-current="true"]{border-color:var(--encre)}
.galerie-points{display:none;justify-content:center;gap:6px;margin-top:12px}
.galerie-points span{width:6px;height:6px;border-radius:6px;background:var(--encre);opacity:.2;transition:width .25s,opacity .25s}
.galerie-points span.actif{width:18px;opacity:.8}
@media (max-width:960px){.galerie-vignettes{display:none}.galerie-points{display:flex}}
.vue-3d .ouvrir-3d{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:inline-flex;align-items:center;gap:8px;padding:10px 16px;border:1px solid rgba(0,0,0,.08);border-radius:999px;background:#fff;color:#14161b;font:600 14px/1 var(--f-texte,system-ui);cursor:pointer}
.vue-3d .ouvrir-3d.charge{opacity:.7;cursor:progress}
/* les films : la vidéo sur la couleur de son studio (une vidéo verticale entre deux bandes dans la galerie), son bouton
   pause en bas à droite */
.film{position:relative;width:100%;height:100%;background:var(--film-fond,var(--surface))}
.film video{display:block;width:100%;height:100%;object-fit:contain}
.film-bouton{position:absolute;right:12px;bottom:12px;width:36px;height:36px;display:grid;place-items:center;padding:0;border:0;border-radius:999px;background:rgba(20,22,27,.62);color:#fff;cursor:pointer}
.film-bouton svg{width:14px;height:14px}
.film-bouton .icone-pause,.film-bouton.lit .icone-lire{display:none}
.film-bouton.lit .icone-pause{display:block}
.film-bouton:focus-visible{outline:2px solid #fff;outline-offset:2px}
.vignette-film{position:relative}
.vignette-film span{position:absolute;inset:auto 4px 4px auto;display:grid;place-items:center;width:18px;height:18px;border-radius:999px;background:rgba(20,22,27,.82);color:#fff}
.vignette-film span svg{width:9px;height:9px}
.films{display:grid;grid-template-columns:repeat(var(--n,3),minmax(0,320px));justify-content:center;gap:clamp(16px,2.2vw,36px)}
.film-carte{margin:0;min-width:0}
.film-carte .film{aspect-ratio:9/16;height:auto;border-radius:var(--r-img);overflow:hidden}
.film-carte .film video{object-fit:cover}
.film-carte figcaption{margin-top:12px;font-size:15px;color:var(--doux)}
/* une scène qui vit, posée sur sa photo : la photo d'abord, le film s'y fond quand il est lu */
.ouverture-image,.bandeau-image{position:relative}
.film-fond{position:absolute;inset:0;background:transparent}
.film-fond video{object-fit:cover;opacity:0;transition:opacity .6s ease}
.film-fond video.vit{opacity:1}
.film-fond .film-bouton{z-index:2}
.ouverture-image::after,.bandeau-image::after{pointer-events:none}
.film-tel{display:none}
@media (max-width:720px){.film-tel{display:block}.sauf-tel{display:none}}
@media (prefers-reduced-motion:reduce){.film-fond video{transition:none}}
@media (max-width:820px){.films{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:62%;justify-content:start;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin-inline:calc(-1 * var(--marge));padding-inline:var(--marge);scroll-padding-inline:var(--marge)}.films::-webkit-scrollbar{display:none}.film-carte{scroll-snap-align:start}}
.vignette-3d{position:relative}
.vignette-3d span{position:absolute;inset:auto 4px 4px auto;padding:2px 5px;border-radius:4px;background:rgba(20,22,27,.82);color:#fff;font:700 10px/1.2 system-ui}
.voile-3d{position:fixed;inset:0;z-index:90;display:grid;place-items:center;background:rgba(240,240,242,.98);animation:apparait .2s ease-out}
@keyframes apparait{from{opacity:0}to{opacity:1}}
.voile-3d model-viewer{width:min(92vw,1100px);height:min(86vh,820px);--poster-color:transparent}
@media (max-width:900px){.voile-3d model-viewer{width:100vw;height:100dvh}}
.fermer-3d{position:absolute;top:max(14px,env(safe-area-inset-top));right:14px;width:44px;height:44px;border-radius:999px;border:1px solid rgba(0,0,0,.1);background:#fff;color:#14161b;font:400 28px/1 system-ui;cursor:pointer}
.sans-defil,.sans-defil body{overflow:hidden}

.boite{min-width:0;max-width:500px}
@media (max-width:960px){.boite{max-width:640px}}
.boite-avis{display:inline-flex;align-items:center;gap:8px;margin-bottom:12px;font-size:14px;color:var(--doux);text-decoration:none}
.boite-titre{font-size:clamp(28px,2.6vw,38px)}
.caps .boite-titre{font-size:clamp(32px,3vw,46px)}
.boite-accroche{margin-top:12px;font-size:17px;line-height:1.55;color:var(--doux);text-wrap:pretty}
.prix{display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 12px;margin-top:18px}
.prix-actuel{font-size:23px;font-weight:600;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
.prix-detail{font-size:14px;color:var(--doux)}
.prix-eco{font-size:13.5px;font-weight:600;color:var(--accent-texte)}
.puces{list-style:none;padding:0;margin-top:22px;display:grid;gap:9px}
.puces li{display:flex;gap:10px;align-items:flex-start;font-size:15.5px;line-height:1.5}
.puces .ic{width:18px;height:18px;margin-top:3px;color:var(--accent-texte);stroke-width:2}
.choix{display:grid;gap:22px;margin-top:26px;padding-top:26px;border-top:1px solid var(--ligne)}
.groupe{border:0;margin:0;padding:0;min-width:0}
.groupe legend{padding:0;margin-bottom:10px;font-size:14px;color:var(--doux)}
.groupe legend b{color:var(--encre);font-weight:600}
.pastilles{display:flex;flex-wrap:wrap;gap:8px}
.pastille{position:relative}
.pastille input{position:absolute;opacity:0;pointer-events:none}
.pastille span{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:8px 16px;border:1px solid var(--ligne-forte);border-radius:var(--r-btn);background:var(--fond);font-size:15px;transition:border-color .15s,box-shadow .15s}
.pastille span:hover{border-color:var(--encre)}
.pastille input:checked+span{border-color:var(--encre);box-shadow:inset 0 0 0 1px var(--encre)}
.pastille input:focus-visible+span{outline:2px solid var(--encre);outline-offset:2px}
.pastille .teinte{width:18px;height:18px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.16)}
.pastille.epuise s{opacity:.6;text-decoration-thickness:1px}
.pastille.epuise .teinte{opacity:.45}
.pastille.epuise small{margin-left:2px;font-size:12px;color:var(--doux)}
.lots{display:grid;gap:8px}
.lot{position:relative;display:block}
.lot input{position:absolute;opacity:0;pointer-events:none}
.lot-carte{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:14px;padding:14px 16px;border:1px solid var(--ligne-forte);border-radius:var(--r);background:var(--fond);transition:border-color .15s,background-color .15s}
.lot-rond{width:18px;height:18px;border-radius:50%;border:1.5px solid var(--ligne-forte);display:grid;place-items:center}
.lot-rond::after{content:"";width:8px;height:8px;border-radius:50%;background:var(--encre);transform:scale(0);transition:transform .15s}
.lot-nom{font-weight:600;font-size:15px;line-height:1.3}
.lot-nom small{display:block;margin-top:2px;font-weight:400;font-size:13px;color:var(--doux)}
.lot-prix{text-align:right;font-weight:600;font-variant-numeric:tabular-nums;line-height:1.3}
.lot-prix s{display:block;font-weight:400;font-size:13px;color:var(--doux)}
.lot-etiquette{position:absolute;top:-9px;right:14px;padding:2px 8px;border-radius:4px;background:var(--encre);color:var(--fond);font-size:11.5px;font-weight:600}
.lot input:checked+.lot-carte{border-color:var(--encre);box-shadow:inset 0 0 0 1px var(--encre);background:var(--surface)}
.lot input:checked+.lot-carte .lot-rond{border-color:var(--encre)}
.lot input:checked+.lot-carte .lot-rond::after{transform:scale(1)}
.lot input:focus-visible+.lot-carte{outline:2px solid var(--encre);outline-offset:2px}
.quantite{display:inline-flex;align-items:center;height:48px;border:1px solid var(--ligne-forte);border-radius:var(--r-btn)}
.quantite button{width:44px;height:100%;border:0;background:none;display:grid;place-items:center}
.quantite .ic{width:16px;height:16px}
.quantite output{min-width:32px;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.actions{display:grid;gap:10px}
.btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:10px;min-height:54px;padding:0 24px;border:1px solid transparent;border-radius:var(--r-btn);font-weight:600;font-size:16px;line-height:1.2;text-decoration:none;cursor:pointer;transition:background-color .15s,border-color .15s,opacity .15s;-webkit-tap-highlight-color:transparent}
.btn-principal{background:var(--btn);color:var(--sur-btn)}
.btn-principal:hover{opacity:.9}
.btn-principal:active{opacity:.8}
.btn-principal .txt{display:inline-flex;align-items:baseline;gap:12px}
.btn-prix{font-weight:400;font-variant-numeric:tabular-nums}
.btn-second{background:transparent;color:var(--encre);border-color:var(--ligne-forte)}
.btn-second:hover{border-color:var(--encre)}
.btn[disabled]{opacity:.5;cursor:not-allowed}
.btn .ok{display:none}
.btn.ajoute .txt{display:none}
.btn.ajoute .ok{display:inline-flex;align-items:center;gap:8px;animation:apparait .25s ease-out}
.btn.charge{color:transparent}
.btn.charge::after{content:"";position:absolute;width:20px;height:20px;border-radius:50%;border:2px solid var(--sur-btn);border-right-color:transparent;animation:tourne .7s linear infinite}
@keyframes tourne{to{transform:rotate(360deg)}}
.bientot{font-size:14px;color:var(--doux);text-align:center}
.infos{list-style:none;padding:0;margin-top:22px;display:grid;gap:10px;font-size:14.5px;line-height:1.45;color:var(--doux)}
.infos li{display:flex;gap:10px;align-items:flex-start}
.infos .ic{width:18px;height:18px;margin-top:1px;color:var(--encre)}
.infos b{color:var(--encre);font-weight:600}
.plis{margin-top:28px;border-top:1px solid var(--ligne)}
.pli{border-bottom:1px solid var(--ligne)}
.pli summary{list-style:none;display:flex;align-items:center;justify-content:space-between;gap:16px;padding:17px 0;font-weight:600;font-size:15.5px;cursor:pointer}
.pli summary::-webkit-details-marker{display:none}
.pli summary .ic{width:18px;height:18px;transition:transform .25s}
.pli[open] summary .ic{transform:rotate(180deg)}
.pli-corps{padding:0 0 20px;color:var(--doux);font-size:15px;line-height:1.6}
.pli-corps p{margin:0 0 10px}
.pli-corps p:last-child{margin:0}
.specs{display:grid;grid-template-columns:minmax(0,auto) minmax(0,1fr);gap:8px 20px;margin:0}
.specs dt{color:var(--doux)}
.specs dd{margin:0;color:var(--encre)}
@supports (interpolate-size:allow-keywords){:root{interpolate-size:allow-keywords}details::details-content{height:0;overflow:clip;transition:height .3s cubic-bezier(.2,.7,.2,1),content-visibility .3s allow-discrete}details[open]::details-content{height:auto}}
.rupture{margin-top:2px;padding:14px;border-radius:10px;background:#fdf1d7;color:#6b4a00;font-size:15px}
.retour{margin-top:12px;padding-top:12px;border-top:1px solid rgba(107,74,0,.18)}
.retour label{display:block;margin-bottom:8px;font-size:14px;font-weight:600}
.retour-ligne{display:flex;flex-wrap:wrap;gap:8px}
.retour-ligne input{flex:1 1 170px;min-width:0;min-height:48px;padding:10px 14px;border:1px solid rgba(107,74,0,.4);border-radius:8px;background:#fff;color:#1b1b1b;font-size:16px}
.retour-ligne input:focus{outline:0;border-color:#6b4a00;box-shadow:0 0 0 3px rgba(107,74,0,.2)}
.retour-ligne .btn{flex:0 0 auto;min-height:48px;padding:0 18px;font-size:15px;background:#6b4a00;color:#fff}
.retour-note{margin-top:8px;font-size:13px}
.retour .message{margin-top:10px}

/* les sections : des filets, pas des cartes */
.section{padding-block:clamp(72px,9vw,128px);border-top:1px solid var(--ligne)}
.colonnes{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:44px clamp(24px,3vw,48px)}
.colonne-texte{padding-top:20px;border-top:1px solid var(--encre)}
.colonne-texte p{margin-top:10px;color:var(--doux);font-size:15.5px;line-height:1.6;max-width:40ch}
.etape-n{display:grid;place-items:center;width:30px;height:30px;margin-bottom:18px;border:1px solid var(--ligne-forte);border-radius:50%;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums}
.details{display:grid;gap:clamp(56px,8vw,120px)}
.detail-image.portrait{aspect-ratio:4/5}
.benefices-suite{margin-top:clamp(56px,8vw,96px)}
/* le bandeau : l'image large du studio, plein cadre, la phrase de la marque posée dessus */
.bandeau{position:relative;color:#fff;border-top:1px solid var(--ligne)}
.bandeau-image{margin:0;height:min(76vh,760px);min-height:400px;overflow:hidden;background:var(--surface)}
.bandeau-image img{width:100%;height:100%;object-fit:cover}
.bandeau-image::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.55),rgba(0,0,0,0) 60%)}
.bandeau-texte{position:absolute;left:0;right:0;bottom:clamp(32px,5.5vw,72px);z-index:1}
.bandeau-titre{max-width:17ch;color:#fff}
.bandeau-sous{margin-top:14px;max-width:44ch;font-size:clamp(16px,1.35vw,18px);line-height:1.5;color:rgba(255,255,255,.88)}
@media (max-width:720px){.bandeau{color:var(--encre)}.bandeau-image{height:auto;min-height:0;aspect-ratio:16/9}.bandeau-image::after{display:none}.bandeau-texte{position:static;padding-block:24px 8px}.bandeau-titre{color:var(--encre)}.bandeau-sous{color:var(--doux)}}
/* les moments : trois situations de la vraie vie, en grand, avec leur légende ; défilent sur téléphone */
.moments{display:grid;grid-template-columns:repeat(var(--n,3),minmax(0,1fr));gap:clamp(12px,1.6vw,24px)}
.moment{margin:0;min-width:0}
.moment-image{aspect-ratio:4/5;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.moment-image img{width:100%;height:100%;object-fit:cover}
.moment figcaption{margin-top:12px;font-size:15px;line-height:1.45;color:var(--doux)}
@media (max-width:820px){.moments{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:80%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin-inline:calc(-1 * var(--marge));padding-inline:var(--marge);scroll-padding-inline:var(--marge)}.moments::-webkit-scrollbar{display:none}.moment{scroll-snap-align:start}}
.note-ia{margin-top:18px;font-size:13px;color:var(--doux)}
/* les gros plans : une grille de détails, chacun avec son image recadrée dans une vraie photo ; défilent sur téléphone */
.gros-plans{display:grid;grid-template-columns:repeat(var(--n,3),minmax(0,1fr));gap:clamp(20px,2.6vw,44px)}
.gros-plan{min-width:0}
.gros-plan-image{margin:0 0 22px;aspect-ratio:1/1;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.gros-plan-image img{width:100%;height:100%;object-fit:cover}
.gros-plan p{margin-top:10px;color:var(--doux);font-size:16px;line-height:1.6;max-width:42ch}
@media (max-width:820px){.gros-plans{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:80%;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin-inline:calc(-1 * var(--marge));padding-inline:var(--marge);scroll-padding-inline:var(--marge)}.gros-plans::-webkit-scrollbar{display:none}.gros-plan{scroll-snap-align:start}}
/* la fiche : le vrai produit, sur la couleur douce de la marque */
.fiche-image{margin:28px 0 0;max-width:380px;aspect-ratio:1/1;overflow:hidden;border-radius:var(--r-img);background:var(--accent-doux)}
.fiche-image img{width:100%;height:100%;object-fit:contain;padding:10%;mix-blend-mode:multiply}
.fiche-posee{aspect-ratio:4/5;background:var(--surface)}
.fiche-posee img{object-fit:cover;padding:0;mix-blend-mode:normal}
@media (max-width:860px){.fiche-image{display:none}}
.detail{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(32px,6vw,96px);align-items:center}
.detail:nth-child(even) .detail-image{order:2}
@media (max-width:820px){.detail{grid-template-columns:1fr;gap:24px}.detail:nth-child(even) .detail-image{order:0}}
.detail-image{aspect-ratio:1/1;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.detail-image img{width:100%;height:100%;object-fit:cover}
.detail-texte{max-width:460px}
.detail-texte p{margin-top:16px;color:var(--doux);font-size:17px;line-height:1.6}
.comparaison{display:grid;grid-template-columns:1fr 1fr;max-width:1000px;border:1px solid var(--ligne-forte);border-radius:var(--r);overflow:hidden}
@media (max-width:700px){.comparaison{grid-template-columns:1fr}}
.colonne{padding:clamp(24px,3vw,40px)}
.colonne h3{margin-bottom:20px;font-size:15px;font-weight:600}
.colonne ul{list-style:none;padding:0;display:grid;gap:14px}
.colonne li{display:flex;gap:12px;align-items:flex-start;font-size:15.5px;line-height:1.5}
.colonne .ic{width:18px;height:18px;margin-top:3px}
.colonne.sans{color:var(--doux)}
.colonne.avec{background:var(--surface)}
.colonne.avec .ic{color:var(--accent-texte);stroke-width:2}
.fiche-grille{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:clamp(32px,6vw,96px);align-items:start}
@media (max-width:860px){.fiche-grille{grid-template-columns:1fr;gap:0}}
.fiche{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.5fr);margin:0;border-top:1px solid var(--ligne)}
.fiche dt,.fiche dd{margin:0;padding:14px 0;border-bottom:1px solid var(--ligne);font-size:15.5px}
.fiche dt{padding-right:24px;color:var(--doux)}
@media (max-width:560px){.fiche{grid-template-columns:1fr}.fiche dt{padding-bottom:0;border-bottom:0}.fiche dd{padding-top:2px}}
.dans-la-boite{margin-top:36px}
.dans-la-boite h3{margin-bottom:10px;font-size:15.5px;font-weight:600}
.dans-la-boite ul{padding-left:18px;color:var(--doux);display:grid;gap:4px}
.guides-liste{border-top:1px solid var(--ligne);max-width:900px}
.guide-ligne{display:flex;align-items:center;gap:24px;padding:24px 0;border-bottom:1px solid var(--ligne);color:var(--encre);text-decoration:none}
.guide-ligne-texte{flex:1;min-width:0;display:grid;gap:8px}
.guide-ligne-chapo{color:var(--doux);font-size:15px;line-height:1.55}
.guide-ligne .ic{transition:transform .15s}
.guide-ligne:hover .ic{transform:translateX(3px)}
.faq{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);gap:clamp(32px,6vw,96px);align-items:start}
@media (max-width:860px){.faq{grid-template-columns:1fr;gap:0}}
.faq .entete{position:sticky;top:100px}
@media (max-width:860px){.faq .entete{position:static}}
.faq-contact{margin-top:16px;color:var(--doux);font-size:15.5px;max-width:34ch}
.faq-liste{border-top:1px solid var(--ligne)}
.final{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(32px,6vw,96px);align-items:center}
@media (max-width:820px){.final{grid-template-columns:1fr}}
.final-image{aspect-ratio:1/1;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.final-image img{width:100%;height:100%;object-fit:cover}
.final-texte .prix{margin:24px 0 20px}
.final-texte .btn{min-width:min(100%,280px)}
.final-note{margin-top:14px;font-size:14px;color:var(--doux)}
/* l'appel final posé sur l'image d'ouverture, plein cadre */
.final-plein{position:relative;border-top:1px solid var(--ligne);overflow:hidden}
.final-fond{margin:0;position:absolute;inset:0;background:var(--surface)}
.final-fond img{width:100%;height:100%;object-fit:cover}
.final-fond::after{content:"";position:absolute;inset:0;background:rgba(0,0,0,.18)}
.final-plein .cadre{position:relative;z-index:1;padding-block:clamp(96px,13vw,190px)}
.final-carte{max-width:500px;padding:clamp(28px,3.6vw,48px);background:var(--fond);color:var(--encre);border-radius:var(--r)}
.final-carte .titre{font-size:clamp(28px,2.8vw,40px)}
.final-carte .btn{width:100%}
@media (max-width:720px){.final-plein .cadre{padding-block:44vh 24px}.final-carte{max-width:none}}

/* les avis des clients */
.etoiles{color:var(--encre);letter-spacing:2px;font-size:14px;line-height:1;white-space:nowrap}
.etoiles .vides{color:var(--ligne-forte)}
.etoiles.grandes{font-size:20px}
.avis-resume{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin-top:16px}
.avis-resume b{font-size:17px}
.avis-resume span:last-child{color:var(--doux);font-size:15px}
.avis-liste{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:0 clamp(24px,3vw,48px)}
.page .avis-liste{grid-template-columns:1fr;margin-top:28px}
.avis-carte{display:grid;gap:10px;align-content:start;padding:22px 0;border-top:1px solid var(--ligne)}
.avis-carte header{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px}
.avis-carte header strong{font-size:15px}
.avis-verifie{display:inline-flex;align-items:center;gap:5px;font-size:13px;color:var(--doux)}
.avis-verifie svg{width:14px;height:14px}
.avis-carte .avis-texte{font-size:16px;line-height:1.55;overflow-wrap:anywhere}
.avis-carte .avis-dates{font-size:13px;color:var(--doux)}
.avis-reponse{padding:12px 14px;border-left:2px solid var(--encre);background:var(--surface);font-size:15px}
.avis-reponse span{color:var(--doux);font-size:13px}
.avis-reponse p{margin-top:6px;overflow-wrap:anywhere}
.avis-regles{margin-top:24px;max-width:70ch;font-size:14px;color:var(--doux)}
.note-choix{border:0;padding:0;margin:0;display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.note-choix legend{float:left;width:100%;margin-bottom:8px;padding:0;font-size:14px;font-weight:600}
.note-choix label{position:relative;cursor:pointer;line-height:1;padding:4px}
.note-choix input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.note-choix .e{font-size:34px;color:var(--ligne-forte);transition:color .15s}
.note-choix input:checked+.e,.note-choix label:has(~ label input:checked) .e{color:var(--encre)}
.note-choix label:has(input:focus-visible){outline:2px solid var(--encre);outline-offset:2px;border-radius:4px}
.case-ligne{display:flex;gap:10px;align-items:flex-start;font-size:15px;cursor:pointer}
.case-ligne input{width:20px;height:20px;margin:2px 0 0;flex:none;accent-color:var(--encre)}

/* pied de page */
.pied{--pf:var(--encre);--pt:var(--fond);background:var(--pf);color:var(--pt);padding-block:clamp(56px,7vw,88px) 28px}
.sombre .pied{--pf:var(--surface);--pt:var(--encre)}
.pied a{text-decoration:none;color:color-mix(in srgb,var(--pt) 72%,transparent);transition:color .15s}
.pied a:hover{color:var(--pt)}
.pied-grille{display:grid;grid-template-columns:minmax(0,1.6fr);grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:40px 32px}
@media (max-width:860px){.pied-grille{grid-template-columns:1fr 1fr;grid-auto-flow:row}}
@media (max-width:520px){.pied-grille{grid-template-columns:1fr}}
.pied .marque-nom{display:inline-block;margin-bottom:14px;font-size:26px;color:var(--pt)}
.pied p{color:color-mix(in srgb,var(--pt) 66%,transparent);font-size:14.5px;max-width:32ch}
.pied-titre{margin-bottom:14px;font-size:14px;font-weight:600;color:var(--pt)}
.pied ul{list-style:none;padding:0;display:grid;gap:10px;font-size:14.5px}
.pied-bas{display:flex;flex-wrap:wrap;justify-content:space-between;gap:12px;margin-top:56px;padding-top:24px;border-top:1px solid color-mix(in srgb,var(--pt) 14%,transparent);font-size:13px;color:color-mix(in srgb,var(--pt) 60%,transparent)}

/* le panier */
.panier{position:fixed;inset:0;z-index:80}
.panier-voile{position:absolute;inset:0;background:rgba(10,10,12,.4);opacity:0;transition:opacity .3s}
.panier.ouvert .panier-voile{opacity:1}
.panier-tiroir{position:absolute;top:0;right:0;bottom:0;width:min(440px,100%);display:flex;flex-direction:column;background:var(--fond);color:var(--encre);transform:translateX(102%);transition:transform .38s cubic-bezier(.2,.75,.2,1)}
.panier.ouvert .panier-tiroir{transform:none}
.panier-tete{display:flex;align-items:center;justify-content:space-between;padding:18px 22px;border-bottom:1px solid var(--ligne)}
.panier-tete h2{font-size:17px;font-weight:600}
.panier-tete button{width:40px;height:40px;border:0;border-radius:50%;background:var(--surface);display:grid;place-items:center}
.progression{padding:14px 22px 0;font-size:13.5px;color:var(--doux)}
.progression-barre{height:4px;margin-top:9px;border-radius:4px;background:var(--surface);overflow:hidden}
.progression-barre i{display:block;height:100%;width:0;background:var(--encre);border-radius:4px;transition:width .4s cubic-bezier(.2,.7,.2,1)}
.panier-lignes{list-style:none;margin:0;padding:8px 22px;overflow-y:auto;flex:1}
.ligne{display:grid;grid-template-columns:72px 1fr auto;gap:14px;align-items:center;padding:16px 0;border-bottom:1px solid var(--ligne)}
.ligne img{width:72px;height:72px;object-fit:cover;border-radius:calc(var(--r-img) * .5);background:var(--surface)}
.ligne-nom{font-weight:600;font-size:15px;line-height:1.3}
.ligne-detail{margin-top:3px;font-size:13px;color:var(--doux)}
.ligne-actions{display:flex;align-items:center;gap:10px;margin-top:9px}
.ligne .quantite{height:36px}
.ligne .quantite button{width:34px}
.ligne-retirer{border:0;background:none;padding:4px;font-size:13px;color:var(--doux);text-decoration:underline;text-underline-offset:3px}
.ligne-prix{align-self:start;font-weight:600;font-variant-numeric:tabular-nums}
.panier-vide{flex:1;display:grid;place-content:center;gap:14px;padding:30px;text-align:center;color:var(--doux)}
.panier-pied{display:grid;gap:12px;padding:18px 22px calc(18px + env(safe-area-inset-bottom));border-top:1px solid var(--ligne)}
.panier-total{display:flex;justify-content:space-between;font-size:17px;font-weight:600}
.panier-note,.panier-cgv{margin:0;font-size:13px;color:var(--doux)}
.panier-cgv a{color:var(--encre)}
.panier-securite{display:flex;align-items:center;justify-content:center;gap:7px;margin:0;font-size:12.5px;color:var(--doux)}
.panier-securite .ic{width:15px;height:15px}
.panier-erreur{margin:0;padding:10px 12px;border-radius:8px;background:#fde8e8;color:#9c1d24;font-size:14px}
.volant{position:fixed;z-index:90;border-radius:8px;object-fit:cover;pointer-events:none}

/* la barre d'achat qui suit, quand le bouton n'est plus à l'écran */
.barre{position:fixed;left:0;right:0;bottom:0;z-index:60;display:flex;align-items:center;gap:12px;padding:10px max(var(--marge),calc((100vw - 1280px) / 2 + var(--marge))) calc(10px + env(safe-area-inset-bottom));background:var(--fond);border-top:1px solid var(--ligne);transform:translateY(105%);visibility:hidden;transition:transform .3s cubic-bezier(.2,.75,.2,1),visibility 0s .3s}
.barre.visible{transform:none;visibility:visible;transition:transform .3s cubic-bezier(.2,.75,.2,1),visibility 0s}
.barre img{width:44px;height:44px;object-fit:cover;border-radius:calc(var(--r-img) * .5);background:var(--surface)}
.barre-txt{flex:1;min-width:0;line-height:1.3}
.barre-txt b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.barre-txt span{font-size:14px;color:var(--doux);font-variant-numeric:tabular-nums}
.barre .btn{min-height:46px;padding:0 22px;font-size:15px}

/* pages (légal, merci, suivi, contact, avis, guides) */
.page{padding-block:clamp(48px,7vw,96px)}
.page .cadre{max-width:820px}
.page h1{margin-bottom:20px;font-size:clamp(32px,4vw,48px)}
.page h2{margin:40px 0 12px;font-size:21px;font-weight:600;letter-spacing:-.01em}
.page h3{margin:26px 0 8px;font-size:17px;font-weight:600}
.page p,.page li{color:var(--doux);font-size:16px}
.page p+p{margin-top:12px}
.page ul,.page ol{padding-left:22px;margin-top:10px}
.page strong{color:var(--encre)}
.page a:not(.btn){color:var(--encre)}
.encadre{margin:22px 0;padding:20px 22px;border-radius:var(--r);background:var(--surface)}
.encadre p{margin:0 0 10px}
.encadre p:last-child{margin:0}
.formulaire{display:grid;gap:16px;margin-top:28px}
.champ{display:grid;gap:7px}
.champ label{font-size:14px;font-weight:600}
.champ input,.champ textarea,.champ select{min-height:50px;padding:12px 15px;border:1px solid var(--ligne-forte);border-radius:min(var(--r),10px);background:var(--fond);font-size:16px;transition:border-color .15s,box-shadow .15s}
.champ textarea{min-height:150px;resize:vertical}
.champ textarea.court{min-height:96px}
.champ input:focus,.champ textarea:focus,.champ select:focus{outline:0;border-color:var(--encre);box-shadow:0 0 0 3px var(--accent-doux)}
.champ .aide{font-size:13px;color:var(--doux)}
.deux{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.deux .champ{align-content:start}
@media (max-width:600px){.deux{grid-template-columns:1fr}}
.actions-ligne{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
.message{padding:14px 16px;border-radius:10px;font-size:15px}
.message.ok{background:#e4f6ec;color:#0f5f3a}
.message.ko{background:#fde8e8;color:#9c1d24}
.frise{list-style:none;padding:0;margin:28px 0 0;display:grid}
.page .frise{padding:0}
.frise li{position:relative;display:grid;grid-template-columns:28px 1fr;gap:14px;padding-bottom:22px;color:var(--doux)}
.frise li::before{content:"";z-index:1;width:14px;height:14px;margin:5px 0 0 7px;border-radius:50%;border:2px solid var(--ligne-forte);background:var(--fond)}
.frise li::after{content:"";position:absolute;left:13px;top:20px;bottom:0;width:2px;background:var(--ligne)}
.frise li:last-child::after{display:none}
.frise li.fait{color:var(--encre)}
.frise li.fait::before{background:var(--encre);border-color:var(--encre)}
.recap{margin-top:24px;padding:6px 20px;border:1px solid var(--ligne);border-radius:var(--r)}
.recap .ligne{grid-template-columns:60px 1fr auto}
.recap .ligne:last-child{border-bottom:0}
.recap .ligne img{width:60px;height:60px}
.grand-check{display:grid;place-items:center;width:64px;height:64px;margin-bottom:24px;border-radius:50%;background:var(--btn);color:var(--sur-btn)}
.grand-check .ic{width:30px;height:30px;stroke-width:2.2}
.fil{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:22px;font-size:13px;color:var(--doux)}
.page .fil a{color:inherit}
.page .guides-liste{margin-top:28px}
.page .guide-ligne{color:var(--encre)}
.guide h1{margin-bottom:18px}
.guide .chapo{margin:0 0 26px;font-size:clamp(18px,1.7vw,21px);line-height:1.55;color:var(--encre)}
.guide h2{margin:44px 0 14px;font-size:clamp(23px,2.4vw,30px);line-height:1.15}
.guide p,.guide li{font-size:17px;line-height:1.7}
.guide li{margin:6px 0}
.sommaire{margin:0 0 10px;padding:18px 22px;border-radius:var(--r);background:var(--surface)}
.sommaire p{margin:0 0 8px;font-weight:600;font-size:14px;color:var(--encre)}
.sommaire ol{margin:0;padding-left:20px}
.sommaire li{margin:3px 0;font-size:15px}
.guide-produit{display:grid;grid-template-columns:200px 1fr;gap:24px;align-items:center;margin:48px 0 10px;padding:22px;border-top:1px solid var(--ligne);border-bottom:1px solid var(--ligne)}
.guide-produit figure{aspect-ratio:1;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.guide-produit img{width:100%;height:100%;object-fit:cover}
.guide-produit .packshot img{object-fit:contain;padding:10px}
.guide-produit-marque{font-size:14px;color:var(--doux)}
.page .guide-produit-titre{margin:4px 0 8px;font-size:22px;line-height:1.15;color:var(--encre)}
.guide-produit .prix{margin:12px 0}
.page .guide-produit .btn{color:var(--sur-btn)}
.guides-suite{display:grid;gap:8px;margin-top:34px}
.page .guides-suite-titre{margin:0 0 6px;font-size:15px}
.guides-suite a{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;border-top:1px solid var(--ligne);color:var(--encre);text-decoration:none;font-weight:600}
.guides-suite svg{width:18px;height:18px;flex:none}
@media (max-width:640px){.guide-produit{grid-template-columns:1fr}.guide-produit figure{max-width:220px}}

/* ce qui change d'une direction à l'autre */
.d-luxe .marque-nom{font-family:var(--f-texte);font-weight:500;font-size:15px;text-transform:uppercase;letter-spacing:.32em;font-variation-settings:normal}
.d-luxe .btn{font-size:13px;font-weight:500;text-transform:uppercase;letter-spacing:.14em}
.d-luxe .section{padding-block:clamp(88px,11vw,160px)}
.d-brut .annonce{background:var(--accent);color:#0a0a0a}
.borde .btn,.borde .lot-carte,.borde .pastille span,.borde .comparaison,.borde .quantite{border:var(--bord) solid var(--encre)}
.borde .btn-principal{box-shadow:3px 3px 0 var(--encre)}
.borde .btn-principal:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--encre)}

/* la maison : l'accueil d'une boutique de secteur, les cartes de ses produits, ses engagements, son histoire */
.maison-ouverture .ouverture-titre{font-size:clamp(40px,5.6vw,84px);max-width:14ch}
.maison-ouverture .btn{margin-top:28px;min-width:0}
.maison-tete{padding-block:clamp(40px,6vw,96px) clamp(56px,7vw,112px)}
.maison-tete-in{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:clamp(32px,5vw,88px);align-items:center}
.maison-tete h1{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);line-height:var(--t-haut);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);font-size:clamp(40px,5.4vw,80px);max-width:13ch;text-wrap:balance}
.maison-tete .sous{margin-top:22px}
.maison-tete .btn{margin-top:34px;min-width:0}
.maison-mosaique{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(2,minmax(0,1fr));gap:clamp(10px,1.2vw,18px);aspect-ratio:6/5}
.maison-mosaique figure{margin:0;min-height:0;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.maison-mosaique figure:first-child{grid-row:span 2}
.maison-mosaique[data-n="1"]{grid-template-columns:1fr;grid-template-rows:1fr;aspect-ratio:4/5}
.maison-mosaique[data-n="2"]{grid-template-rows:1fr;aspect-ratio:8/5}
.maison-mosaique[data-n="2"] figure:first-child{grid-row:auto}
.maison-mosaique img{width:100%;height:100%;object-fit:cover}
.maison-mosaique .packshot img{object-fit:contain;padding:9%}
@media (max-width:860px){.maison-tete-in{grid-template-columns:1fr}.maison-mosaique{order:-1}}
.collection+.collection{margin-top:clamp(64px,8vw,120px)}
.collections-split .collection{display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:clamp(32px,5vw,80px);align-items:start}
.collections-split .collection .entete{position:sticky;top:100px;margin-bottom:0}
.collections-split .cartes,.collections-split .cartes[data-n="2"]{grid-template-columns:repeat(2,minmax(0,1fr));max-width:none}
.collections-split .cartes[data-n="3"],.collections-split .cartes[data-n="4"]{grid-template-columns:repeat(3,minmax(0,1fr))}
@media (max-width:960px){.collections-split .collection{grid-template-columns:1fr;gap:0}.collections-split .collection .entete{position:static;margin-bottom:clamp(28px,4vw,44px)}}
.cartes{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:clamp(30px,3vw,48px) clamp(12px,1.6vw,24px)}
.cartes[data-n="3"]{grid-template-columns:repeat(3,minmax(0,1fr))}
.cartes[data-n="2"]{grid-template-columns:repeat(2,minmax(0,1fr));max-width:860px}
@media (max-width:1100px){.cartes[data-n="4"]{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:700px){.cartes,.cartes[data-n]{grid-template-columns:repeat(2,minmax(0,1fr))}}
.carte-produit{display:flex;flex-direction:column;gap:6px;min-width:0;color:inherit;text-decoration:none}
.carte-image{position:relative;display:block;aspect-ratio:4/5;margin-bottom:10px;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.carte-image img{display:block;width:100%;height:100%;object-fit:cover}
.carte-image.packshot img,.carte-seconde.packshot img{object-fit:contain;padding:9%}
.carte-seconde{position:absolute;inset:0;background:var(--surface);opacity:0;transition:opacity .3s ease}
.sombre .carte-image.packshot,.sombre .carte-seconde.packshot{background:#eef0f3}
@media (hover:hover){.carte-produit:hover .carte-seconde{opacity:1}}
.carte-produit:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:var(--r-img)}
.carte-nom{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);font-size:clamp(17px,1.4vw,20px);line-height:1.2;text-wrap:balance}
.carte-accroche{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--doux);font-size:14.5px;line-height:1.45}
.carte-prix{margin-top:2px;font-weight:600;font-variant-numeric:tabular-nums}
.entete-ligne{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:16px 32px}
.lien-fleche{display:inline-flex;align-items:center;gap:8px;padding-bottom:3px;border-bottom:1px solid var(--ligne-forte);color:var(--encre);font-weight:600;text-decoration:none}
.lien-fleche .ic{width:16px;height:16px}
.maison-engagements{padding-block:clamp(40px,5vw,72px)}
.engagements{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:0;padding:0;list-style:none;border-block:1px solid var(--ligne)}
.engagements li{display:flex;flex-direction:column;gap:10px;padding:clamp(28px,3.4vw,44px) clamp(18px,2.6vw,40px)}
.engagements li:first-child{padding-left:0}
.engagements li+li{border-left:1px solid var(--ligne)}
.engagements .ic{width:26px;height:26px;color:var(--accent-texte)}
.engagements strong{font-size:17px;line-height:1.3}
.engagements p{margin:0;color:var(--doux);font-size:15px;line-height:1.55}
@media (max-width:820px){.engagements{grid-template-columns:1fr}.engagements li{padding-inline:0}.engagements li+li{border-left:0;border-top:1px solid var(--ligne)}}
.histoire{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(32px,6vw,96px);align-items:center}
.histoire.sans-image{grid-template-columns:minmax(0,1fr) minmax(0,1.6fr);align-items:start}
.histoire.sans-image .histoire-texte p:first-child{margin-top:0}
.histoire-image{margin:0;aspect-ratio:4/5;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.histoire-image img{width:100%;height:100%;object-fit:cover}
.histoire-texte p{max-width:56ch;margin-top:18px;font-size:clamp(17px,1.4vw,19px);line-height:1.65;text-wrap:pretty}
@media (max-width:820px){.histoire{grid-template-columns:1fr}}

/*@@MAISON@@*/
/* ── la maison : ses pages (vitrine/maison.js) ──
   Douze colonnes, des légendes plutôt que des cartes, des filets plutôt que des fonds, une seule très grande ligne de
   titre par page. Les directions donnent les couleurs et les polices ; « architecture » serre encore le trait. */
.m-tete-in{display:flex;align-items:center;gap:clamp(16px,3vw,48px);height:64px}
.m-nav{display:flex;gap:clamp(18px,2.2vw,34px);margin-right:auto;font-size:14.5px}
.m-nav a{text-decoration:none;color:var(--doux)}
.m-nav a:hover,.m-nav a[aria-current]{color:var(--encre)}
.m-nav a[aria-current]{text-decoration:underline;text-underline-offset:.35em;text-decoration-color:var(--accent)}
.m-menu{display:none;margin-left:auto;position:relative}
.m-menu summary{list-style:none;cursor:pointer;font-size:14.5px;line-height:1;padding:15px 0}
.m-menu summary::-webkit-details-marker{display:none}
.m-menu-liens{position:absolute;right:0;top:calc(100% + 8px);display:flex;flex-direction:column;min-width:220px;padding:8px 0;background:var(--fond);border:1px solid var(--ligne-forte)}
.m-menu-liens a{padding:10px 18px;text-decoration:none}
.m-menu-liens a:hover{background:var(--surface)}
@media (max-width:860px){.m-nav{display:none}.m-menu{display:block}}
.m-panier{position:relative;display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0;border:0;background:none;font-size:14.5px;line-height:1}
.m-panier .compte{position:static;transform:none;min-width:0;height:auto;padding:0;border-radius:0;background:none;color:inherit;font:inherit;line-height:inherit}
.m-panier .compte::before{content:"("}
.m-panier .compte::after{content:")"}
.m-panier .compte.secoue{animation:none}
.m-panier .compte.plein{font-weight:600}
.maison{display:block}
.m-titre-xxl,.m-titre-xl,.m-titre-l,.m-titre-m,.m-collection-nom,.m-carte-nom,.m-pied-mot{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire)}
.m-titre-xxl{font-size:clamp(48px,8.4vw,136px);line-height:var(--t-haut);max-width:14ch;text-wrap:balance}
.m-titre-xl{font-size:clamp(38px,5vw,72px);line-height:1;max-width:20ch;text-wrap:balance}
.m-titre-l{font-size:clamp(30px,3.6vw,54px);line-height:1}
.m-titre-m{font-size:clamp(24px,2.2vw,32px);line-height:1.08}
.m-meta{color:var(--doux);font-size:14px;line-height:1.45}
.m-ref{color:var(--doux);font-size:12.5px;font-variant-numeric:tabular-nums}
.m-lien{display:inline-block;color:var(--encre);font-size:15px;text-decoration:underline;text-underline-offset:.3em;text-decoration-thickness:1px}
.m-lien:hover{text-decoration-color:var(--accent);color:var(--accent-texte)}
.m-section{padding-block:clamp(56px,7vw,112px);border-top:1px solid var(--ligne-forte)}
.m-section-premiere{border-top:0;padding-top:clamp(24px,3vw,40px)}
.m-entete{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:12px 32px;margin-bottom:clamp(28px,3.6vw,52px)}
/* l'ouverture */
.m-ouverture-image{position:relative;margin:0;height:min(88vh,980px);min-height:420px;overflow:hidden;background:var(--surface)}
.m-ouverture-image img{width:100%;height:100%;object-fit:cover}
.m-ouverture-image.packshot img{object-fit:contain;padding:6%}
.m-ouverture-image.cadree{height:min(72vh,760px)}
.m-ouverture-image.cadree img{object-fit:contain;padding:clamp(16px,3vw,40px)}
.m-ouverture-texte{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:20px;padding-block:clamp(28px,4vw,56px) clamp(48px,6vw,96px)}
.m-ouverture-texte h1{grid-column:1/span 9}
.m-ouverture-cote{grid-column:10/span 3;align-self:end;display:flex;flex-direction:column;gap:14px;font-size:15.5px;line-height:1.5}
@media (max-width:900px){.m-ouverture-texte h1,.m-ouverture-cote{grid-column:1/-1}.m-ouverture-image{height:68vh;min-height:360px}}
/* les collections */
.m-collections{margin:0;padding:0;list-style:none;border-top:1px solid var(--ligne-forte)}
.m-collections li{border-bottom:1px solid var(--ligne-forte)}
.m-collections li:last-child{border-bottom:0}
.m-collection{display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"nom n" "texte vignettes";gap:10px 32px;padding-block:clamp(22px,2.6vw,36px);color:inherit;text-decoration:none}
.m-collection-nom{grid-area:nom;font-size:clamp(36px,5.6vw,88px);line-height:.95}
.m-collection-n{grid-area:n;align-self:start;justify-self:end;color:var(--doux);font-size:14px;padding-top:.6em}
.m-collection-texte{grid-area:texte;max-width:60ch;color:var(--doux);font-size:15px;line-height:1.5}
.m-collection-vignettes{grid-area:vignettes;display:flex;gap:8px;justify-content:flex-end}
.m-vignette{display:block;width:clamp(64px,7vw,104px);aspect-ratio:4/5;overflow:hidden;background:var(--surface)}
.m-vignette img{width:100%;height:100%;object-fit:cover}
.m-vignette.packshot img{object-fit:contain;padding:8%}
@media (hover:hover){.m-collection:hover .m-collection-nom{color:var(--accent-texte)}}
@media (max-width:700px){.m-collection{grid-template-columns:1fr;grid-template-areas:"nom" "n" "texte" "vignettes"}.m-collection-vignettes{justify-content:flex-start}}
/* la grille des pièces : douze colonnes, trois formes */
.m-grille{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:clamp(36px,4vw,64px) clamp(12px,1.6vw,24px);align-items:stretch}
.m-carte{grid-column:span 4;display:flex;flex-direction:column;gap:12px;min-width:0;color:inherit;text-decoration:none}
.m-carte[data-forme="l"]{grid-column:span 6}
.m-carte[data-forme="s"]{grid-column:span 3}
.m-carte[data-forme="plein"]{grid-column:1/-1}
.m-carte[data-forme="centre"]{grid-column:4/span 6}
.m-carte-image{position:relative;display:block;flex:1 0 auto;aspect-ratio:4/5;overflow:hidden;border-radius:var(--r-img);background:var(--surface)}
.m-carte[data-forme="l"] .m-carte-image{aspect-ratio:3/2}
.m-carte[data-forme="s"] .m-carte-image{aspect-ratio:3/4}
.m-carte[data-forme="plein"] .m-carte-image{aspect-ratio:21/9}
.m-carte[data-forme="centre"] .m-carte-image{aspect-ratio:4/5}
.m-carte-image img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.m-carte-image.packshot img,.m-carte-seconde.packshot img{object-fit:contain;padding:9%}
.m-carte-seconde{position:absolute;inset:0;background:var(--surface);opacity:0;transition:opacity .3s ease}
@media (hover:hover){.m-carte:hover .m-carte-seconde{opacity:1}}
.m-carte:focus-visible{outline:2px solid var(--accent);outline-offset:4px}
.m-carte-legende{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 16px;align-items:baseline}
.m-carte-legende .m-ref{grid-column:1/-1}
.m-carte-nom{font-size:clamp(18px,1.5vw,22px);line-height:1.15;letter-spacing:-.01em}
.m-carte-prix{font-size:15px;font-variant-numeric:tabular-nums;white-space:nowrap}
.m-carte-detail{grid-column:1/-1;color:var(--doux);font-size:13.5px;line-height:1.4}
.m-grille-3 .m-carte{grid-column:span 4}
@media (max-width:760px){.m-grille{grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 12px}.m-carte,.m-carte[data-forme],.m-grille-3 .m-carte{grid-column:span 1}.m-carte[data-forme] .m-carte-image{aspect-ratio:4/5}.m-carte[data-mobile="plein"]{grid-column:1/-1}.m-carte[data-forme="centre"]{grid-column:1/-1}.m-carte[data-mobile="plein"] .m-carte-image{aspect-ratio:4/3}.m-carte-legende{grid-template-columns:1fr}.m-carte-prix{margin-top:2px}}
/* les compositions */
.m-compos{display:flex;flex-direction:column;gap:clamp(56px,6vw,96px)}
.m-compo{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:20px clamp(16px,2vw,28px);align-items:start}
.m-compo-image{position:relative;grid-column:1/span 8;margin:0;aspect-ratio:3/2;overflow:hidden;background:var(--surface)}
.m-compo-image img{width:100%;height:100%;object-fit:cover}
.m-compo-image.packshot img{object-fit:contain;padding:8%}
.m-compo-texte{grid-column:9/span 4;display:flex;flex-direction:column;gap:16px}
.m-compo:nth-child(even) .m-compo-image{grid-column:5/span 8;grid-row:1}
.m-compo:nth-child(even) .m-compo-texte{grid-column:1/span 4;grid-row:1}
.m-compo-texte>p{color:var(--doux);font-size:15.5px;line-height:1.55}
.m-compo-liste{margin:8px 0 0;padding:0;list-style:none;border-top:1px solid var(--ligne-forte)}
.m-compo-liste a{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:14px;padding:12px 0;border-bottom:1px solid var(--ligne);color:inherit;text-decoration:none;font-size:15px}
.m-compo-liste a:hover span:nth-child(2){text-decoration:underline;text-underline-offset:.25em}
.m-compo-prix,.m-compo-total span:last-child{font-variant-numeric:tabular-nums}
.m-compo-texte>.m-compo-total{display:flex;justify-content:space-between;color:var(--encre);font-weight:600;font-size:15.5px}
@media (max-width:900px){.m-compo-image,.m-compo-texte,.m-compo:nth-child(even) .m-compo-image,.m-compo:nth-child(even) .m-compo-texte{grid-column:1/-1;grid-row:auto}}
/* l'atelier et les engagements */
.m-colonnes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px clamp(24px,4vw,64px);max-width:1100px}
.m-colonnes p{font-size:clamp(16.5px,1.3vw,18.5px);line-height:1.6;text-wrap:pretty}
@media (max-width:820px){.m-colonnes{grid-template-columns:1fr}}
.m-engagements{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 clamp(20px,3vw,48px);margin:clamp(36px,4vw,56px) 0 0;padding:0;list-style:none}
.m-engagements li{padding-top:18px;border-top:1px solid var(--ligne-forte)}
.m-engagements strong{display:block;font-size:16.5px;margin-bottom:8px}
.m-engagements p{color:var(--doux);font-size:15px;line-height:1.55}
@media (max-width:820px){.m-engagements{grid-template-columns:1fr;gap:28px}}
.m-faits{margin:0 0 20px;padding:0;list-style:none;font-size:clamp(17px,1.4vw,20px);line-height:1.5}
.m-faits li{padding:12px 0;border-bottom:1px solid var(--ligne)}
.m-pleine{position:relative;margin:clamp(24px,3vw,40px) 0 0;height:min(78vh,860px);min-height:340px;overflow:hidden;background:var(--surface)}
.m-pleine img{width:100%;height:100%;object-fit:cover}
.m-pleine.packshot img{object-fit:contain;padding:6%}
/* les pages : le fil d'Ariane, l'en-tête de page */
.m-fil{padding-top:20px;font-size:13px;color:var(--doux)}
.m-fil ol{display:flex;flex-wrap:wrap;gap:6px;margin:0;padding:0;list-style:none}
.m-fil li+li::before{content:"/";margin-right:6px;color:var(--doux)}
.m-fil a{color:inherit;text-decoration:none}
.m-fil a:hover{color:var(--encre);text-decoration:underline}
.m-tete-page{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:20px;padding-block:clamp(28px,4vw,64px) clamp(28px,4vw,56px)}
.m-tete-page h1{grid-column:1/span 8}
.m-tete-cote{grid-column:9/span 4;align-self:end;display:flex;flex-direction:column;gap:12px;font-size:15.5px;line-height:1.55}
@media (max-width:900px){.m-tete-page h1,.m-tete-cote{grid-column:1/-1}}
.m-liste-liens{margin:0;padding:0;list-style:none;border-top:1px solid var(--ligne-forte)}
.m-liste-liens a{display:flex;justify-content:space-between;align-items:baseline;gap:20px;padding:18px 0;border-bottom:1px solid var(--ligne-forte);color:inherit;text-decoration:none;font-size:clamp(20px,2vw,28px)}
.m-liste-liens a:hover span:first-child{color:var(--accent-texte)}
/* l'index : le tableau d'un plan */
.m-index-tete,.m-index-ligne{display:grid;grid-template-columns:56px minmax(0,2.2fr) minmax(0,1.2fr) minmax(0,1.5fr) minmax(0,1.4fr) 96px;gap:16px;align-items:baseline}
.m-index-tete{padding-bottom:10px;border-bottom:1px solid var(--encre);color:var(--doux);font-size:12.5px}
.m-index{margin:0;padding:0;list-style:none}
.m-index li{border-bottom:1px solid var(--ligne-forte)}
.m-index-ligne{position:relative;padding:16px 0;color:inherit;text-decoration:none;font-size:15px}
.m-index-ref,.m-index-prix{font-variant-numeric:tabular-nums}
.m-index-ref,.m-index-col,.m-index-mat,.m-index-dim{color:var(--doux)}
.m-index-nom{font-size:clamp(17px,1.4vw,20px);line-height:1.2}
.m-index-prix{text-align:right}
.m-index-apercu{position:absolute;right:120px;top:50%;z-index:3;width:clamp(160px,15vw,220px);aspect-ratio:4/5;overflow:hidden;background:var(--surface);opacity:0;transform:translateY(-50%);pointer-events:none;transition:opacity .2s ease}
.m-index-apercu img{width:100%;height:100%;object-fit:cover}
.m-index-apercu.packshot img{object-fit:contain;padding:8%}
@media (hover:hover){.m-index-ligne:hover{background:var(--surface)}.m-index-ligne:hover .m-index-apercu{opacity:1}}
.m-index-ligne:focus-visible .m-index-apercu{opacity:1}
@media (max-width:860px){.m-index-tete{display:none}.m-index-ligne{grid-template-columns:44px minmax(0,1fr) auto;grid-template-areas:"ref nom prix" "ref details details";row-gap:4px}.m-index-ref{grid-area:ref}.m-index-nom{grid-area:nom}.m-index-prix{grid-area:prix}.m-index-col{display:none}.m-index-mat,.m-index-dim{grid-area:details;font-size:13.5px}.m-index-dim{display:none}.m-index-apercu{display:none}}
/* le journal */
.m-articles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 clamp(20px,3vw,48px);margin:0;padding:0;list-style:none}
.m-article{display:flex;flex-direction:column;gap:12px;height:100%;padding-top:20px;border-top:1px solid var(--ligne-forte);color:inherit;text-decoration:none}
.m-article-titre{font-family:var(--f-titre);font-stretch:var(--t-etire);font-weight:var(--t-poids);font-size:clamp(22px,1.9vw,28px);line-height:1.1;letter-spacing:-.02em}
.m-article-chapo{color:var(--doux);font-size:15px;line-height:1.55}
.m-article:hover .m-article-titre{text-decoration:underline;text-underline-offset:.15em;text-decoration-thickness:1px}
.m-articles-tous{row-gap:48px}
@media (max-width:820px){.m-articles{grid-template-columns:1fr;gap:28px}}
.m-lecture{max-width:820px;padding-block:clamp(28px,4vw,56px) clamp(56px,7vw,96px)}
.m-lecture h2{margin:48px 0 14px;font-family:var(--f-titre);font-stretch:var(--t-etire);font-weight:var(--t-poids);font-size:clamp(24px,2.4vw,32px);line-height:1.1;letter-spacing:-.02em}
.m-lecture h3{margin:28px 0 8px;font-size:18px}
.m-lecture p,.m-lecture li{font-size:18px;line-height:1.7;max-width:68ch}
.m-lecture p{margin:0 0 16px}
.m-lecture ul{margin:0 0 16px;padding-left:20px}
.m-chapo{margin-top:24px!important;font-size:clamp(19px,1.7vw,22px)!important;line-height:1.55!important}
.m-appel{margin-top:36px!important;padding-top:18px;border-top:1px solid var(--ligne-forte)}
/* les questions */
.m-faq .faq-liste{max-width:900px;margin-bottom:24px}
/* le pied de la maison : ses colonnes, puis sa signature en très grand */
.m-pied{background:var(--fond);color:var(--encre);border-top:1px solid var(--ligne-forte);padding-block:clamp(48px,6vw,80px) 24px}
.m-pied a{color:inherit}
.m-pied-grille{display:grid;grid-template-columns:minmax(0,1.6fr) repeat(4,minmax(0,1fr));gap:32px}
.m-pied-grille ul{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px;font-size:14.5px}
.m-pied-grille ul a{text-decoration:none;color:var(--doux)}
.m-pied-grille ul a:hover{color:var(--encre)}
.m-pied-grille p{color:var(--doux);font-size:14.5px;line-height:1.5;max-width:36ch}
.m-pied-titre{margin-bottom:14px!important;color:var(--encre)!important;font-weight:600}
@media (max-width:980px){.m-pied-grille{grid-template-columns:1fr 1fr}}
@media (max-width:520px){.m-pied-grille{grid-template-columns:1fr}}
.m-pied-signature{margin-top:clamp(48px,7vw,112px);overflow:hidden}
.m-pied-logo{width:100%;height:auto;max-height:28vw}
.m-pied-mot{display:block;font-size:min(22vw,calc((100vw - 2 * var(--marge)) / (var(--n,8) * .5)));line-height:.82;white-space:nowrap}
.m-pied-bas{margin-top:24px;border-top:1px solid var(--ligne-forte);color:var(--doux)}
/* une pièce dans sa maison */
.m-piece .m-fil{padding-bottom:4px}
.m-film{position:absolute;inset:0}

/*@@ARCHI@@*/
/* ── la direction « architecture » : le noir du plan, des filets nets, des légendes ── */
.d-architecture{--ligne-forte:var(--encre)}
.d-architecture body{font-size:15.5px;font-stretch:100%}
.d-architecture .annonce{background:var(--fond);color:var(--doux);border-bottom:1px solid var(--ligne)}
.d-architecture .annonce-in{justify-content:flex-start;gap:6px 36px;max-width:none}
.d-architecture .annonce .ic{display:none}
.d-architecture .cadre{max-width:1680px}
.d-architecture .tete{border-bottom:1px solid var(--encre)}
.d-architecture .m-nav a{color:var(--encre)}
.d-architecture .marque-nom{font-size:21px;letter-spacing:-.02em;font-stretch:88%}
.d-architecture .m-section{border-top-color:var(--encre)}
.d-architecture .m-entete{padding-top:0}
.d-architecture .m-titre-xxl{font-size:clamp(56px,10vw,168px);line-height:.86;letter-spacing:-.055em;word-spacing:.08em;font-stretch:76%}
.d-architecture .m-titre-l{font-stretch:80%;letter-spacing:-.04em}
.d-architecture .m-collection-nom{font-stretch:76%;letter-spacing:-.05em;line-height:.9}
.d-architecture .m-carte-nom{font-family:var(--f-texte);font-stretch:100%;font-weight:500;font-size:16px;letter-spacing:0}
.d-architecture .m-carte-legende{padding-top:2px;border-top:1px solid var(--encre)}
.d-architecture .m-carte-legende .m-ref{padding-top:8px}
.d-architecture .m-carte-prix{font-size:16px}
.d-architecture .m-ouverture-image{height:min(92vh,1040px)}
@media (max-width:900px){.d-architecture .m-ouverture-image{height:min(60vh,125vw);min-height:320px}}
.d-architecture .m-ouverture-image.cadree{height:min(72vh,760px)}
@media (max-width:900px){.d-architecture .m-ouverture-image.cadree{height:min(56vh,110vw)}}
.d-architecture .m-index-tete{border-bottom-color:var(--encre)}
.d-architecture .m-pied{border-top-color:var(--encre)}
.d-architecture .m-pied-mot{font-stretch:75%;letter-spacing:-.06em}
.d-architecture .btn{font-weight:500;letter-spacing:0}
.d-architecture .section{border-top-color:var(--encre)}
.d-architecture .titre,.d-architecture .ouverture-titre{font-stretch:80%}
.d-architecture .faq-liste,.d-architecture .pli{border-color:var(--encre)}
.d-architecture .pli summary{font-weight:500}
.d-architecture ::selection{background:var(--accent);color:#fff}

/*@@FIN@@*/
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  *,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important;transition-delay:0s!important}
}
@media print{.tete,.annonce,.barre,.panier{display:none!important}}
`;

// Ce qu'une page reçoit : la base, plus les pages de la maison si c'en est une (ou une de ses pièces), plus la direction
// « architecture » si c'est la sienne ; les commentaires restent ici, pas dans les pages (moins lourd à charger)
const sansNotes = (x) => x.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n');
const [AVANT, RESTE] = CSS.split('/*@@MAISON@@*/');
const [MAISON, RESTE2] = RESTE.split('/*@@ARCHI@@*/');
const [ARCHI, APRES] = RESTE2.split('/*@@FIN@@*/');
const PARTS = { base: sansNotes(AVANT), maison: sansNotes(MAISON), archi: sansNotes(ARCHI), fin: sansNotes(APRES) };
// (la fin, les mouvements réduits et l'impression, vient en dernier : elle l'emporte sur tout le reste)
function cssPour(o) { o = o || {}; return PARTS.base + (o.maison ? PARTS.maison : '') + (o.architecture ? PARTS.archi : '') + PARTS.fin; }

module.exports = { CSS, cssPour, PARTS };
