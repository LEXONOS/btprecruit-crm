// La feuille de style de la vitrine : une seule pour toutes les boutiques. Les couleurs, les polices et les formes
// viennent des variables posées par la direction artistique (lib/comptoir/directions.js) ; les classes sur <html>
// (d-*, sombre, borde, caps) règlent le peu qui change d'une direction à l'autre.
// Ici, ce qui sert partout : la typographie, la boîte d'achat, le panier, les pages de service et le légal. Les grandes
// images, les cartes, la galerie et les sections de vente sont dans css-scene.js, qui vient après.
// Rien ne bouge tout seul : le mouvement répond à un geste (ouvrir, ajouter, déplier) et se coupe avec « réduire les
// animations ».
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
.marque-nom{font-size:25px;line-height:1;text-decoration:none;white-space:nowrap}
.marque-nom.a-logo{display:inline-flex;align-items:center}
.logo-img{height:28px;width:auto;display:block}
.compte{position:absolute;top:3px;right:1px;min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:var(--encre);color:var(--fond);font-size:11px;font-weight:600;line-height:18px;text-align:center;transform:scale(0);transition:transform .2s}
.compte.plein{transform:scale(1)}
.compte.secoue{animation:secoue .45s}
@keyframes secoue{30%{transform:scale(1.3)}60%{transform:scale(.92)}100%{transform:scale(1)}}

.packshot img{mix-blend-mode:multiply}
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
.films{display:grid;grid-template-columns:repeat(var(--n,3),minmax(0,320px));justify-content:center;gap:clamp(16px,2.2vw,36px)}
.film-carte{margin:0;min-width:0}
.film-carte .film{aspect-ratio:9/16;height:auto;border-radius:var(--r-img);overflow:hidden}
.film-carte .film video{object-fit:cover}
.film-carte figcaption{margin-top:12px;font-size:15px;color:var(--doux)}
/* une scène qui vit, posée sur sa photo : la photo d'abord, le film s'y fond quand il est lu */
.film-fond{position:absolute;inset:0;background:transparent}
.film-fond video{object-fit:cover;opacity:0;transition:opacity .6s ease}
.film-fond video.vit{opacity:1}
.film-fond .film-bouton{z-index:2}
@media (prefers-reduced-motion:reduce){.film-fond video{transition:none}}
@media (max-width:820px){.films{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:62%;justify-content:start;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;margin-inline:calc(-1 * var(--marge));padding-inline:var(--marge);scroll-padding-inline:var(--marge)}.films::-webkit-scrollbar{display:none}.film-carte{scroll-snap-align:start}}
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
.faq-liste{border-top:1px solid var(--ligne)}
.final-note{margin-top:14px;font-size:14px;color:var(--doux)}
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
.d-brut .annonce{background:var(--accent);color:#0a0a0a}
.borde .btn,.borde .s-lot-in,.borde .pastille span,.borde .quantite{border:var(--bord) solid var(--encre)}
.borde .btn-principal{box-shadow:3px 3px 0 var(--encre)}
.borde .btn-principal:active{transform:translate(2px,2px);box-shadow:1px 1px 0 var(--encre)}

/*@@MAISON@@*/
.maison{display:block}
.m-meta{color:var(--doux);font-size:14px;line-height:1.45}
.m-faits{margin:0 0 20px;padding:0;list-style:none;font-size:clamp(17px,1.4vw,20px);line-height:1.5}
.m-faits li{padding:12px 0;border-bottom:1px solid var(--ligne)}
.m-lecture{max-width:820px;padding-block:clamp(28px,4vw,56px) clamp(56px,7vw,96px)}
.m-lecture h2{margin:48px 0 14px;font-family:var(--f-titre);font-stretch:var(--t-etire);font-weight:var(--t-poids);font-size:clamp(24px,2.4vw,32px);line-height:1.1;letter-spacing:-.02em}
.m-lecture h3{margin:28px 0 8px;font-size:18px}
.m-lecture p,.m-lecture li{font-size:18px;line-height:1.7;max-width:68ch}
.m-lecture p{margin:0 0 16px}
.m-lecture ul{margin:0 0 16px;padding-left:20px}
.m-chapo{margin-top:24px!important;font-size:clamp(19px,1.7vw,22px)!important;line-height:1.55!important}
.m-appel{margin-top:36px!important;padding-top:18px;border-top:1px solid var(--ligne-forte)}
.m-film{position:absolute;inset:0}
/*@@ARCHI@@*/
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
function cssPour(o) { o = o || {}; return PARTS.base + (o.maison ? PARTS.maison : '') + require('./css-scene').CSS + (o.architecture ? PARTS.archi : '') + PARTS.fin; }

module.exports = { CSS, cssPour, PARTS };
