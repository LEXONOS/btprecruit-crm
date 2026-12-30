// La feuille de style de la scène (lib/comptoir/vitrine/scene.js) : l'ouverture, l'interrupteur, la galerie, la
// démonstration, les panneaux, les cartes sur leur mur de couleur, la toise, le pied. Elle vient après la feuille de base
// (css.js) et reprend ses variables ; la couleur du mur, la nuit et le bouton viennent de scene.variables.
// Le parti pris : des images d'abord, plein cadre, sur les couleurs de la marque. Une seule chose spectaculaire (la
// lumière qu'on allume, ou le produit montré de près), tout le reste net et calme. Rien ne bouge tout seul.
'use strict';

const CSS = String.raw`
html{--s-gout:clamp(18px,3.4vw,60px);--s-e:cubic-bezier(.3,.7,.2,1);--s-d:.9s}
body{font-size:17px;line-height:1.55;transition:background-color var(--s-d) var(--s-e),color var(--s-d) var(--s-e)}
html.nuit{--fond:var(--nuit)!important;--surface:var(--nuit-surface)!important;--encre:#f7f0e6!important;--doux:#b9b8c0!important;--ligne:rgba(255,240,220,.17)!important;--ligne-forte:rgba(255,240,220,.34);--mur-pale:color-mix(in srgb,var(--mur) 17%,#0f111b)!important;--mur-clair:color-mix(in srgb,var(--mur) 26%,#0b0e18)!important;--mur-fonce:color-mix(in srgb,var(--mur) 20%,#0a0a10)!important;--accent-texte:#ffd9a0!important;--btn:var(--cta)!important;--sur-btn:var(--sur-cta)!important;color-scheme:dark}
::view-transition-group(*){animation-duration:.42s;animation-timing-function:cubic-bezier(.3,.7,.2,1)}
@view-transition{navigation:auto}
.net,.net *{transition:none!important}
.s-cadre{width:100%;max-width:1760px;margin-inline:auto;padding-inline:var(--s-gout)}
.s-t1,.s-t2,.s-t3,.s-t4{font-family:var(--f-titre);font-weight:var(--t-poids);letter-spacing:var(--t-inter);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);text-wrap:balance;margin:0}
.s-t1{font-size:clamp(40px,5.7vw,100px);line-height:.97}
.s-t2{font-size:clamp(31px,3.9vw,66px);line-height:1.02}
.s-t3{font-size:clamp(23px,2vw,32px);line-height:1.12}
.s-t4{font-family:var(--f-texte);font-stretch:100%;font-weight:640;text-transform:none;font-variation-settings:normal;font-size:clamp(17px,1.15vw,19.5px);line-height:1.25;letter-spacing:-.01em}
.caps .s-t1{font-size:clamp(50px,7.6vw,132px);line-height:.9}.caps .s-t2{font-size:clamp(40px,5vw,84px);line-height:.94}.caps .s-t3{font-size:clamp(28px,2.6vw,42px);line-height:1}
.s-section{padding-block:clamp(68px,8.4vw,150px)}
.s-section+.s-section:not(.s-teinte){padding-top:0}.s-teinte+.s-section:not(.s-teinte){padding-top:clamp(68px,8.4vw,150px)}
.s-teinte{background:var(--mur-pale);transition:background-color var(--s-d) var(--s-e)}
.s-entete{display:flex;justify-content:space-between;align-items:end;gap:18px 48px;margin-bottom:clamp(26px,3.2vw,54px)}
.s-entete p{max-width:44ch;color:var(--doux);text-wrap:pretty}
.s-lien{font-weight:600;text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:.28em;white-space:nowrap}.s-lien:hover{text-decoration-thickness:3px}

/* les boutons : celui qui vend se voit de loin */
.btn{min-height:56px;padding:0 28px;font-weight:650;font-size:17px;border-radius:var(--r-btn);transition:transform .25s var(--s-e),box-shadow .4s var(--s-e),background-color .25s}
.btn-principal,.nuit .btn-principal{background:var(--cta);color:var(--sur-cta);border-color:transparent}
.btn-principal:hover:not(:disabled){background:var(--cta);box-shadow:0 0 0 6px color-mix(in srgb,var(--cta) 26%,transparent),0 14px 44px -10px color-mix(in srgb,var(--cta) 70%,transparent)}
.btn:active:not(:disabled){transform:scale(.985)}
.s-btn-ligne{display:inline-flex;align-items:center;justify-content:center;min-height:56px;padding:0 26px;font-weight:620;border:1.5px solid currentColor;border-radius:var(--r-btn);text-decoration:none;transition:background-color .25s}.s-btn-ligne:hover{background:color-mix(in srgb,currentColor 12%,transparent)}

/* l'annonce et l'en-tête */
.annonce{background:var(--mur-fonce);color:#fff}
.tete{border:0;transition:background-color .35s,color var(--s-d) var(--s-e),box-shadow .35s;background:var(--fond);color:var(--encre)}
.tete.colle{box-shadow:0 1px 0 var(--ligne)}
.s-tete-in{display:flex;align-items:center;gap:clamp(18px,2.4vw,40px);height:72px}
.s-tete-in .marque-nom{margin-right:auto;font-size:clamp(25px,1.9vw,30px)}
.s-nav{display:flex;gap:clamp(18px,2vw,34px);font-size:16px;font-weight:540}
.s-nav a{text-decoration:none;padding:8px 0;background:linear-gradient(currentColor,currentColor) 0 calc(100% - 4px)/0 1.5px no-repeat;transition:background-size .35s var(--s-e)}.s-nav a:hover,.s-nav a[aria-current]{background-size:100% 1.5px}
.s-panier{display:inline-flex;align-items:center;gap:9px;min-height:44px;padding:0 17px;color:inherit;transition:background-color .2s;border:1.5px solid currentColor;border-radius:99px;background:none;font-weight:600;font-size:16px;line-height:1}
.s-panier:hover{background:color-mix(in srgb,currentColor 12%,transparent)}
.s-panier .compte{position:static;transform:none;min-width:0;height:auto;padding:0;background:none;color:inherit;font-size:16px;line-height:1;font-weight:600}
.s-menu{display:none;position:relative}.s-menu summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;gap:10px;font-weight:600;font-size:16px}.s-menu summary::-webkit-details-marker{display:none}
.s-menu summary i{width:20px;height:9px;border-block:2px solid currentColor;transition:height .25s}.s-menu[open] summary i{height:2px}
.s-menu::details-content{height:auto!important;overflow:visible!important;transition:none!important}
.s-menu nav{position:absolute;left:calc(var(--s-gout)*-1);top:100%;width:100vw;background:var(--fond);color:var(--encre);padding:10px var(--s-gout) 26px;box-shadow:0 40px 60px -30px rgba(10,10,20,.4);display:grid}
.s-menu nav a{padding:15px 0;border-bottom:1px solid var(--ligne);text-decoration:none;font-family:var(--f-titre);font-weight:var(--t-poids);font-size:22px;letter-spacing:var(--t-inter)}
.sur-image .tete{position:fixed;inset:0 0 auto;background:transparent;color:var(--s-ouv-encre,var(--sur-mur))}
.sur-image .tete.colle{background:var(--fond);color:var(--encre)}
.sur-image .annonce{display:none}
.nuit.sur-image .tete:not(.colle){color:#fff3e2}
@media (max-width:920px){.s-nav{display:none}.s-menu{display:block}.s-tete-in{height:62px}.s-tete-in .marque-nom{margin-inline:auto}.s-menu,.s-panier{flex:1 0 auto}.s-panier{flex:0 0 auto;padding:0 14px}.s-menu{flex:0 0 78px}}

/* une vue du plateau et son soir */
.s-paire{position:relative;display:block;overflow:hidden;background:var(--mur-clair)}
.s-paire>img,.s-paire>picture>img{width:100%;height:100%;object-fit:cover}.s-paire>picture{display:contents}
.film-tel{display:none}@media (max-width:920px){.film-tel{display:block}.sauf-tel{display:none}}
.s-paire>.s-soir{position:absolute;inset:0;opacity:0;transition:opacity var(--s-d) var(--s-e);transition-delay:calc(var(--k,0)*120ms)}
.nuit .s-soir,.s-mani .s-soir{opacity:1}
@media (hover:hover){.s-carte:hover .s-soir,.s-article:hover .s-soir,.s-porte:hover .s-soir{opacity:1;transition-delay:0s}}
/* l'interrupteur : une plaque murale, celle d'une vraie pièce */
.s-inter{display:inline-flex;align-items:center;gap:14px;border:0;background:none;padding:0;font-weight:620;font-size:17px;text-align:left}
.s-plaque{width:60px;height:60px;border-radius:9px;background:#fbf8f3;box-shadow:inset 0 1px 0 #fff,inset 0 -2px 3px rgba(0,0,0,.08),0 12px 20px -10px rgba(30,15,8,.5),0 1px 2px rgba(30,15,8,.32);display:grid;place-items:center;flex:none;transition:background-color var(--s-d)}
.s-plaque i{width:29px;height:41px;border-radius:4px;background:linear-gradient(#e3dcd2,#fffdf9 58%);box-shadow:0 0 0 1px rgba(60,40,30,.17),inset 0 -3px 4px -2px rgba(0,0,0,.2);transition:background .2s,box-shadow .2s}
.s-inter:hover .s-plaque i{box-shadow:0 0 0 1px rgba(60,40,30,.4),inset 0 -3px 4px -2px rgba(0,0,0,.2)}
.nuit .s-plaque{background:#dcd5cb}.nuit .s-plaque i{background:linear-gradient(#fffdf9 42%,#dbd3c8);box-shadow:0 0 0 1px rgba(60,40,30,.2),inset 0 3px 4px -2px rgba(0,0,0,.22)}
.s-eteindre,.nuit .s-allumer{display:none}.nuit .s-eteindre{display:inline}

/* l'ouverture */
.s-ouv{position:relative;height:min(100svh,980px);min-height:640px;background:var(--mur);color:var(--s-ouv-encre,var(--sur-mur));overflow:hidden;transition:color var(--s-d) var(--s-e)}
.s-ouv>.s-paire{position:absolute;inset:0}.s-ouv>.s-paire>img{object-position:var(--cadrage,74% 50%)}
.s-ouv:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,color-mix(in srgb,var(--mur) var(--voile,74%),transparent) 18%,transparent 62%);transition:opacity var(--s-d)}
.nuit .s-ouv{color:#fff3e2}.nuit .s-ouv:after{opacity:0}
.s-ouv-texte{position:absolute;z-index:3;left:0;right:0;bottom:clamp(34px,7vh,86px)}
.s-ouv-texte .s-t1{max-width:min(12.5em,58vw)}
.s-ouv-sous{font-size:clamp(17px,1.35vw,21.5px);line-height:1.45;max-width:38ch;margin-top:20px;font-weight:500;text-wrap:pretty}
.s-ouv-actes{display:flex;flex-wrap:wrap;align-items:center;gap:14px 20px;margin-top:30px}
.s-ouv-actes .btn{text-decoration:none}
.s-etiq{position:absolute;z-index:4;right:var(--s-gout);bottom:clamp(34px,7vh,86px);background:var(--fond);color:var(--encre);text-decoration:none;padding:13px 18px 14px;min-width:200px;max-width:300px;border-radius:min(var(--r),8px);box-shadow:0 22px 44px -22px rgba(15,8,4,.6);line-height:1.35;transition:background-color var(--s-d),color var(--s-d)}
.s-etiq b{display:block;font-weight:650}.s-etiq span{color:var(--doux)}.s-etiq:hover b{text-decoration:underline;text-underline-offset:.2em}
/* sans vue large : l'image à droite, la couleur de la marque à gauche */
.s-ouv.partagee{display:grid;grid-template-columns:1fr 1fr;height:auto;min-height:min(88svh,860px)}.s-ouv.partagee>.s-paire{position:relative;inset:auto;order:2;min-height:100%}.s-ouv.partagee>.s-paire>img{position:absolute;inset:0;object-position:50% 50%}.s-ouv.partagee:after{display:none}
.s-ouv.partagee .s-ouv-texte{position:static;align-self:end;padding-block:120px clamp(36px,6vw,86px)}.s-ouv.partagee .s-t1{max-width:none;font-size:clamp(38px,4.6vw,82px)}
@media (max-width:920px){
 .s-ouv,.s-ouv.partagee{display:block;height:auto;min-height:0;background:var(--fond);color:var(--encre)}.nuit .s-ouv{color:var(--encre)}
 .s-ouv>.s-paire,.s-ouv.partagee>.s-paire{position:relative;inset:auto;height:min(62svh,600px);min-height:380px}.s-ouv.partagee>.s-paire>img{position:relative}.s-ouv.partagee>.s-paire>.s-soir{position:absolute}.s-ouv:after{display:none}
 .s-ouv-texte,.s-ouv.partagee .s-ouv-texte{position:static;padding-block:26px 38px}.s-ouv-texte .s-t1,.s-ouv.partagee .s-t1{max-width:none;font-size:clamp(38px,10.6vw,60px)}
 .s-ouv-actes .btn{flex:1 0 auto}.s-etiq{display:none}.s-plaque{width:54px;height:54px}
}

/* les faits */
.s-faits{display:grid;grid-template-columns:repeat(var(--n,4),1fr);border-bottom:1px solid var(--ligne)}
.s-faits li{list-style:none;padding:28px var(--s-gout) 30px;border-left:1px solid var(--ligne)}.s-faits li:first-child{border-left:0}
.s-faits{margin:0;padding:0}.s-faits b{display:block;font-weight:650;font-size:clamp(17.5px,1.25vw,20px);letter-spacing:-.01em;line-height:1.25;margin-bottom:4px}.s-faits span{display:block;color:var(--doux);font-size:16px;line-height:1.42;text-wrap:pretty}
@media (max-width:920px){.s-faits{grid-template-columns:1fr 1fr}.s-faits li{padding-block:19px 20px}.s-faits li:nth-child(odd){border-left:0}.s-faits li:nth-child(n+3){border-top:1px solid var(--ligne)}}

/* les cartes : chaque produit sur son mur */
.s-grille{display:grid;grid-template-columns:repeat(12,1fr);gap:clamp(30px,3.2vw,54px) clamp(10px,1.2vw,22px)}
.s-carte{position:relative;grid-column:span 4;display:block}.s-carte.g{grid-column:span 7}.s-carte.m{grid-column:span 5}.s-carte.d{grid-column:span 6}.s-carte.q{grid-column:span 3}
.s-carte-image{position:relative;display:block;aspect-ratio:4/5;overflow:hidden;background:var(--c,var(--mur-clair));border-radius:var(--r-img)}
.s-carte.g .s-carte-image,.s-carte.m .s-carte-image{aspect-ratio:auto;height:clamp(420px,50vw,880px)}.s-carte.d .s-carte-image{aspect-ratio:1/1}
.s-carte-image>.s-paire,.s-carte-image>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.s-carte-image img{transition:opacity var(--s-d) var(--s-e),transform 1.3s var(--s-e)}.s-carte:hover .s-carte-image img{transform:scale(1.022)}
.s-carte-image.packshot{background:var(--mur-pale)}.s-carte-image.packshot>img{object-fit:contain;padding:9%;mix-blend-mode:multiply}.nuit .s-carte-image.packshot{background:#efe9e1}
.s-carte-bas{display:grid;grid-template-columns:1fr auto;gap:3px 16px;padding-top:14px}.s-carte-bas .s-t4 a{text-decoration:none}.s-carte-bas .s-t4 a:after{content:"";position:absolute;inset:0;z-index:2}
.s-carte-prix{font-weight:620;font-size:18px;white-space:nowrap}.s-carte-bas p{grid-column:1/-1;color:var(--doux);font-size:16px;line-height:1.42;text-wrap:pretty}
.s-plus{position:absolute;right:12px;top:auto;z-index:5;min-height:48px;min-width:48px;padding:0 16px;display:inline-flex;align-items:center;justify-content:center;gap:9px;border:0;border-radius:99px;background:#fff;color:#17171c;font-weight:640;font-size:16px;line-height:1;box-shadow:0 10px 24px -12px rgba(0,0,0,.6);transition:background-color .2s,color .2s}
.s-carte-image .s-plus{bottom:12px}.s-plus:hover{background:var(--cta);color:var(--sur-cta)}.s-plus svg{width:17px;height:17px;flex:none;stroke:currentColor;stroke-width:2.2;fill:none;stroke-linecap:round;stroke-linejoin:round}.s-plus.ok{background:var(--cta);color:var(--sur-cta)}
.s-pastilles{grid-column:1/-1;display:flex;gap:7px;margin-top:7px;padding:0}.s-pastilles i{width:17px;height:17px;border-radius:50%;box-shadow:inset 0 0 0 1px rgba(0,0,0,.18)}
@media (max-width:920px){.s-grille{grid-template-columns:1fr 1fr}.s-carte,.s-carte.g,.s-carte.m,.s-carte.d,.s-carte.q{grid-column:span 1}.s-carte.g,.s-carte.seule{grid-column:1/-1}.s-carte.g .s-carte-image,.s-carte.m .s-carte-image{height:auto;aspect-ratio:4/5}.s-carte.d .s-carte-image{aspect-ratio:4/5}.s-carte-bas{grid-template-columns:1fr}.s-plus span{display:none}.s-plus{padding:0}.s-entete{flex-direction:column;align-items:start}}

/* une grande image, une phrase */
.s-mani{position:relative;min-height:min(94svh,940px);display:flex;align-items:end;overflow:hidden;background:var(--mur-fonce);color:#fff6ea}
.s-mani>.s-paire,.s-mani>img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.s-mani:not(.debout)>.s-paire>img{object-position:74% 50%}
.s-mani:after{content:"";position:absolute;inset:0;background:linear-gradient(0deg,color-mix(in srgb,var(--mur-fonce) 78%,#0b0a10) 0,color-mix(in srgb,var(--mur-fonce) 60%,transparent) 30%,transparent 66%);opacity:.94}
.s-mani-in{position:relative;z-index:2;display:grid;grid-template-columns:7fr 5fr;gap:26px 48px;align-items:end;padding-block:clamp(40px,5.4vw,92px)}
.s-mani-in p:not(.s-t2){font-size:clamp(17px,1.3vw,20.5px);line-height:1.52;max-width:46ch;text-wrap:pretty}.s-mani .s-lien{color:inherit}
.s-mani.debout>.s-paire{left:42%;width:58%}.s-mani.debout:after{background:linear-gradient(90deg,var(--mur-fonce) 42%,transparent 72%);opacity:1}.s-mani.debout .s-mani-in{grid-template-columns:minmax(0,6fr) 6fr;align-items:center}.s-mani.debout .s-mani-in>*{grid-column:1}
.s-mani.nue{min-height:0}.s-mani.nue:after{display:none}.s-mani.nue .s-mani-in{padding-block:clamp(64px,8vw,140px)}
@media (max-width:920px){.s-mani.nue{min-height:0}.s-mani-in,.s-mani.debout .s-mani-in{grid-template-columns:1fr}.s-mani{min-height:86svh}.s-mani.debout>.s-paire{left:0;width:100%}.s-mani.debout:after{background:linear-gradient(0deg,var(--mur-fonce) 24%,transparent 78%)}}

/* la page d'achat */
.s-achat{display:grid;grid-template-columns:minmax(0,1.62fr) minmax(360px,1fr);gap:clamp(22px,3.4vw,64px);align-items:start}
.s-achat .galerie{min-width:0}.galerie-cadre{position:relative}
.s-achat .galerie-piste{display:grid;grid-template-columns:1fr 1fr;gap:clamp(6px,.7vw,12px);overflow:visible}
.s-achat .vue{position:relative;margin:0;aspect-ratio:4/5;overflow:hidden;background:var(--mur-pale);border-radius:var(--r-img)}.s-achat .vue.grande{grid-column:1/-1;aspect-ratio:1/1}.s-achat .vue.carree{aspect-ratio:1/1}
.s-achat .vue>img,.s-achat .vue>.s-paire{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.s-achat .vue.packshot>img{object-fit:contain;padding:7%;mix-blend-mode:multiply}.nuit .s-achat .vue.packshot{background:#efe9e1}
.s-achat .vue.premiere{order:-1;display:block;grid-column:1/-1;aspect-ratio:1/1}.s-achat .galerie-piste:has(.premiere) .vue.grande:not(.premiere){grid-column:auto;aspect-ratio:4/5}.s-achat .vue.vide{background:var(--mur)}
.s-achat .vue>.film{position:absolute;inset:0}.s-achat .vue-film,.s-achat .vue-3d{background:var(--surface)}
@media (min-width:821px){.s-achat .vue.extra:not(.premiere){display:none}.s-achat .galerie-points{display:none}}
.s-achat .s-inter.pose{position:absolute;left:20px;bottom:20px;z-index:4;color:var(--s-ouv-encre,#fff);text-shadow:0 1px 14px rgba(0,0,0,.25)}.nuit .s-achat .s-inter.pose{color:#fff3e2}
.s-achat .galerie-note{font-size:14px;color:var(--doux);margin-top:12px}
.achat{padding-bottom:clamp(60px,7vw,120px)}.m-piece .achat{padding-top:0}main>.achat:first-child{padding-top:clamp(8px,1.2vw,22px)}
.s-achat .boite{position:sticky;top:96px;padding:0;max-width:560px}
.s-achat .boite-titre{font-size:clamp(30px,2.9vw,48px);line-height:1.03;margin:0}
.s-achat .boite-accroche{font-size:18px;line-height:1.48;color:var(--doux);margin-top:12px;text-wrap:pretty}
.s-achat .prix{margin-top:20px;display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 14px}.s-achat .prix-actuel{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(28px,2.3vw,36px);letter-spacing:calc(var(--t-inter)*.6);line-height:1.1}.s-prix-note{color:var(--doux);font-size:16px}
.s-achat .puces{margin-top:20px;display:grid;gap:9px}.s-achat .puces .ic{color:var(--accent-texte)}
.s-achat .choix{border-top:1px solid var(--ligne);margin-top:24px;padding-top:22px}
/* les couleurs et les modèles, en images ; quand il y en a beaucoup, deux par ligne */
.pastilles.beaucoup{display:grid;grid-template-columns:1fr 1fr}.pastilles.beaucoup .pastille span{width:100%;min-height:46px;height:100%;padding:6px 12px;line-height:1.2;font-size:15px}.pastille .teinte{flex:none}
.pastilles.en-images{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr))}.en-images .pastille span{flex-direction:column;justify-content:flex-end;gap:6px;width:100%;height:100%;min-height:118px;padding:10px 6px 9px;text-align:center;border-radius:min(var(--r),12px);line-height:1.2;font-size:14.5px}.en-images img{height:62px;width:auto;max-width:88%;object-fit:contain;filter:drop-shadow(0 3px 3px rgba(20,15,10,.22))}.en-images em{font-style:normal}.en-images .pastille input:checked+span{background:var(--mur-pale)}
/* les lots : on voit ce qu'on reçoit */
.s-lots{display:grid;gap:9px}.s-lot{position:relative;display:block;cursor:pointer}.s-lot input{position:absolute;opacity:0;pointer-events:none}
.s-lot-in{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:14px;min-height:76px;padding:10px 18px 10px 12px;border:1.5px solid var(--ligne-forte);border-radius:min(var(--r),14px);transition:border-color .2s,background-color .2s,box-shadow .2s}
.s-lot:hover .s-lot-in{border-color:var(--encre)}.s-lot input:checked+.s-lot-in{border-color:var(--encre);box-shadow:inset 0 0 0 1px var(--encre);background:var(--mur-pale)}.s-lot input:focus-visible+.s-lot-in{outline:2px solid var(--encre);outline-offset:3px}
.s-lot-images{display:flex;height:56px;min-width:58px;justify-content:center;align-items:center;padding-inline:4px}.s-lot-images img{height:100%;width:auto;max-width:74px;object-fit:contain;filter:drop-shadow(0 3px 3px rgba(20,15,10,.22))}.s-lot-images img+img{margin-left:-14px}.s-lot-n{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:30px;line-height:1}
.s-lot-nom{font-weight:640;line-height:1.25}.s-lot-nom small{display:block;font-weight:400;font-size:15.5px;color:var(--doux);margin-top:2px}
.s-lot-prix{text-align:right;font-weight:650;line-height:1.25;white-space:nowrap}.s-lot-prix s{display:block;font-weight:400;font-size:15.5px;color:var(--doux)}
.s-lot-etiq{position:absolute;right:14px;top:-10px;z-index:2;background:var(--cta);color:var(--sur-cta);font-size:14px;font-weight:650;line-height:1;padding:5px 9px;border-radius:5px}
.s-achat .actions{display:grid;gap:10px;margin-top:22px}.s-achat .actions .btn{width:100%;min-height:60px;font-size:18px}
.s-achat .btn-second{border:1.5px solid var(--encre);background:none;color:var(--encre)}
/* la livraison, en trois temps vrais */
.s-trajet{display:grid;grid-template-columns:repeat(3,1fr);margin:24px 0 0;padding:0;list-style:none}.s-trajet li{position:relative;padding-top:20px;font-size:15.5px;line-height:1.35;color:var(--doux);padding-right:12px}.s-trajet li:before{content:"";position:absolute;left:0;top:5px;width:11px;height:11px;border-radius:50%;background:var(--fond);box-shadow:inset 0 0 0 2px var(--encre)}.s-trajet li:first-child:before{background:var(--encre)}.s-trajet li:not(:last-child):after{content:"";position:absolute;left:15px;right:4px;top:10px;border-top:2px solid var(--ligne-forte)}.s-trajet b{display:block;color:var(--encre);font-weight:640}
.s-surs{list-style:none;margin:20px 0 0;padding:16px 0 0;border-top:1px solid var(--ligne);display:grid;gap:9px;font-size:16px}.s-surs li{display:flex;gap:11px;align-items:start}.s-surs .ic{margin-top:2px}.s-cartes{display:flex;flex-wrap:wrap;gap:6px;margin-top:14px}.s-cartes span{border:1px solid var(--ligne-forte);border-radius:5px;font-size:14px;font-weight:600;line-height:1;padding:6px 8px;color:var(--doux)}
.s-achat .plis{margin-top:22px}
@media (max-width:1020px){.s-achat{grid-template-columns:minmax(0,1fr) minmax(330px,.9fr)}.s-achat .galerie-piste{grid-template-columns:1fr}.s-achat .vue{aspect-ratio:4/5}}
@media (max-width:820px){
 .s-achat{display:block;padding-inline:0}.s-achat .galerie{margin-bottom:22px}
 .s-achat .galerie-piste{display:flex;gap:0;overflow-x:auto;scroll-snap-type:x mandatory;scrollbar-width:none;overscroll-behavior-x:contain}.s-achat .galerie-piste::-webkit-scrollbar{display:none}
 .s-achat .vue,.s-achat .vue.grande,.s-achat .vue.carree{flex:0 0 100%;aspect-ratio:1/1.12;scroll-snap-align:start;border-radius:0}
 .s-achat .galerie-points{position:absolute;right:16px;bottom:16px;display:flex;gap:6px;z-index:4;background:rgba(20,15,10,.34);padding:7px 9px;border-radius:99px}.s-achat .galerie-points span{width:7px;height:7px;border-radius:50%;background:#fff;opacity:.5;transition:opacity .2s,width .2s}.s-achat .galerie-points .actif{opacity:1;width:18px;border-radius:9px}
 .s-achat .boite{position:static;max-width:none;padding-inline:var(--s-gout)}.s-achat .galerie-note{padding-inline:var(--s-gout)}.s-achat .s-inter.pose{left:14px;bottom:14px}
}

/* la démonstration : le vrai produit, montré du doigt */
.s-demo{background:var(--mur);color:var(--sur-mur);padding-block:clamp(56px,6.6vw,120px);transition:background-color var(--s-d),color var(--s-d);overflow:hidden}.nuit .s-demo{background:color-mix(in srgb,var(--mur) 38%,#0b0e18);color:#fff3e2}
.s-demo .s-t2{text-align:center;max-width:18em;margin-inline:auto}
.s-demo-scene{position:relative;aspect-ratio:100/var(--h);max-width:1500px;margin:clamp(10px,2vw,30px) auto 0}
.s-demo-scene svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;z-index:2;pointer-events:none}.s-demo-scene path{fill:none;stroke:currentColor;stroke-width:1.5;vector-effect:non-scaling-stroke;opacity:.75}
.s-demo-produit{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}.s-demo-produit img{width:100%;height:auto;filter:drop-shadow(0 34px 30px rgba(20,8,4,.32)) drop-shadow(0 6px 6px rgba(20,8,4,.2))}
.s-point{position:absolute;z-index:3;width:12px;height:12px;margin:-6px;border-radius:50%;background:currentColor;box-shadow:0 0 0 5px color-mix(in srgb,currentColor 28%,transparent);font-size:0}
.s-demo-notes{list-style:none;margin:0;padding:0}.s-demo-notes li{position:absolute;top:var(--y);transform:translateY(-50%);width:23%}.s-demo-notes .g{left:0;text-align:right}.s-demo-notes .d{right:0}
.s-demo-notes h3{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(18px,1.6vw,26px);line-height:1.12;letter-spacing:calc(var(--t-inter)*.7);margin:0}.s-demo-notes p{font-size:16px;line-height:1.42;margin-top:5px;opacity:.86;text-wrap:pretty}
@media (max-width:820px){.s-demo .s-t2{text-align:left}.s-demo-scene{aspect-ratio:auto}.s-demo-scene svg{display:none}.s-demo-produit{position:relative;left:auto;top:auto;transform:none;width:min(100%,430px)!important;margin:26px auto 30px;max-height:none}.s-demo-produit img{max-height:62svh;width:100%;object-fit:contain}.s-point{width:27px;height:27px;margin:-13.5px;background:#fff;color:#17171c;font:700 14px/27px var(--f-texte);text-align:center;font-style:normal;box-shadow:0 3px 10px rgba(0,0,0,.3)}
 .s-demo-notes{display:grid;gap:16px;counter-reset:n}.s-demo-notes li,.s-demo-notes .g,.s-demo-notes .d{position:relative;top:auto;transform:none;width:auto;text-align:left;padding-left:42px;counter-increment:n}.s-demo-notes li:before{content:counter(n);position:absolute;left:0;top:-1px;width:28px;height:28px;border-radius:50%;background:#fff;color:#17171c;font:700 14px/28px var(--f-texte);text-align:center}}

/* les panneaux : ce qu'il change, en images */
.s-panneaux{display:grid;grid-template-columns:repeat(var(--n,3),1fr);gap:clamp(10px,1.1vw,20px)}
.s-panneau{display:flex;flex-direction:column}.s-panneau figure{position:relative;aspect-ratio:4/5;overflow:hidden;border-radius:var(--r-img);background:var(--mur-clair);margin:0}.s-panneau figure>*{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.s-panneau figure.packshot>img{object-fit:contain;padding:9%;mix-blend-mode:multiply}.s-panneau h3{margin-top:18px}.s-panneau p{color:var(--doux);margin-top:6px;max-width:42ch;text-wrap:pretty}
.s-panneau.plein{background:var(--mur);color:var(--sur-mur);border-radius:var(--r-img);padding:clamp(20px,1.9vw,34px);justify-content:end;aspect-ratio:4/5.9;overflow:hidden;position:relative;transition:background-color var(--s-d)}.s-panneau.plein:nth-child(even){background:var(--mur-fonce);color:#fff}.s-panneau.plein p{color:inherit;opacity:.88}.s-panneau.plein h3{font-size:clamp(24px,2.1vw,36px);line-height:1.04;margin:0}.nuit .s-panneau.plein{background:color-mix(in srgb,var(--mur) 40%,#0b0e18);color:#fff3e2}
.s-panneaux.sobres .s-panneau.plein{aspect-ratio:auto;min-height:clamp(210px,19vw,300px);justify-content:space-between;gap:34px}
.s-panneau-photo{position:absolute;inset:0 0 38%;overflow:hidden}.s-panneau-photo img{width:100%;height:100%;object-fit:cover}.s-panneau-objet{position:absolute;inset:7% 11% 44%}.s-panneau-objet img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 18px 16px rgba(20,8,4,.3))}
/* un détail vu de près : le vrai produit, agrandi autour du point que la phrase raconte */
.s-loupe{position:absolute;inset:0 0 34%;overflow:hidden;-webkit-mask-image:linear-gradient(#000 66%,transparent);mask-image:linear-gradient(#000 66%,transparent)}.s-loupe img{position:absolute;left:50%;top:50%;width:var(--w);max-width:none;height:auto;transform:translate(calc(var(--x)*-100%),calc(var(--y)*-100%));filter:drop-shadow(0 18px 16px rgba(20,8,4,.3))}
@media (max-width:820px){.s-panneaux{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:calc(var(--s-gout)*-1);padding-inline:var(--s-gout);scroll-padding-inline:var(--s-gout);scrollbar-width:none}.s-panneaux::-webkit-scrollbar{display:none}.s-panneau{flex:0 0 78%;scroll-snap-align:start}}

/* ce qu'on dit sans image : deux ou trois colonnes nettes */
.s-dits{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:clamp(28px,4vw,72px)}ul.s-dits{list-style:none;margin:0;padding:0}.s-dits p{color:var(--doux);margin-top:10px;max-width:56ch;text-wrap:pretty}.s-cadre.s-dits>p{font-size:clamp(18px,1.4vw,21px);line-height:1.6;color:var(--encre);margin:0}
.s-prose{max-width:64ch}.s-prose p{font-size:clamp(17.5px,1.3vw,20px);line-height:1.6;text-wrap:pretty}.s-prose p+p,.s-prose ul+p{margin-top:16px}
.s-pleine{border-radius:var(--r-img);overflow:hidden}.s-pleine>.s-paire{height:min(78vh,820px)}.s-pleine.portrait>.s-paire{height:min(110vh,1100px)}.s-pleine .packshot>img{object-fit:contain;padding:5%}
/* les portes : une collection vue de loin */
.s-portes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:clamp(10px,1.2vw,22px);list-style:none;margin:0;padding:0}.s-porte{display:block;text-decoration:none}.s-porte>.s-paire{aspect-ratio:3/2;border-radius:var(--r-img)}.s-porte>.packshot>img{object-fit:contain;padding:8%}.s-portes li:only-child .s-paire{aspect-ratio:auto;height:clamp(280px,36vw,560px)}.s-porte-nom{display:flex;justify-content:space-between;align-items:baseline;gap:16px;padding-top:14px}.s-porte-nom span{color:var(--doux)}.s-porte:hover b{text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:.16em}
/* la fiche : le dessin coté et les caractéristiques */
.s-fiche{display:grid;grid-template-columns:5fr 7fr;gap:clamp(30px,5vw,96px);align-items:start}.s-fiche.sans-dessin{grid-template-columns:4fr 8fr}
.s-fiche-image{margin:0;border-radius:var(--r-img);overflow:hidden;background:var(--mur-pale)}.s-fiche-image img{width:100%;height:auto}
.s-cotes{margin:0;background:var(--mur-pale);border-radius:var(--r-img);padding:clamp(48px,6vw,96px) clamp(60px,7vw,110px) clamp(64px,7vw,104px);display:grid;place-items:center;transition:background-color var(--s-d)}
.s-cotes-in{position:relative;height:clamp(300px,34vw,520px);max-width:100%}.s-cotes-in>img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 5px 4px rgba(20,15,10,.2))}
.s-cote-h,.s-cote-l{position:absolute;color:var(--encre);font-size:16px;line-height:1}.s-cote-h{left:-30px;top:0;bottom:0;border-left:1.5px solid currentColor}.s-cote-l{left:0;right:0;bottom:-30px;border-bottom:1.5px solid currentColor}
.s-cote-h:before,.s-cote-h:after{content:"";position:absolute;left:-6px;width:11px;border-top:1.5px solid currentColor}.s-cote-h:before{top:0}.s-cote-h:after{bottom:0}.s-cote-l:before,.s-cote-l:after{content:"";position:absolute;bottom:-6px;height:11px;border-left:1.5px solid currentColor}.s-cote-l:before{left:0}.s-cote-l:after{right:0}
.s-cote-h b{position:absolute;right:14px;top:50%;transform:translateY(-50%);white-space:nowrap;font-weight:640}.s-cote-l b{position:absolute;top:18px;left:50%;transform:translateX(-50%);white-space:nowrap;font-weight:640}
.s-fiche .fiche{margin:clamp(18px,2vw,30px) 0 0}
@media (max-width:820px){.s-fiche,.s-fiche.sans-dessin{grid-template-columns:1fr}.s-cotes-in{height:300px}}

/* le duel : sans, et avec */
.s-duel{display:grid;grid-template-columns:1fr 1.12fr;align-items:stretch}.s-duel>div{padding:clamp(24px,3vw,56px)}
.s-duel h3{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(21px,1.8vw,30px);letter-spacing:calc(var(--t-inter)*.7);line-height:1.1;margin:0 0 20px}.s-duel ul{list-style:none;margin:0;padding:0;display:grid;gap:14px}.s-duel li{display:grid;grid-template-columns:22px 1fr;gap:13px;line-height:1.42;text-wrap:pretty}.s-duel .ic{margin-top:2px}
.s-duel .sans{background:var(--surface);color:var(--doux);margin-block:clamp(14px,1.8vw,30px);border-radius:var(--r-img) 0 0 var(--r-img)}.s-duel .avec{position:relative;background:var(--mur);color:var(--sur-mur);border-radius:var(--r-img);font-weight:540;transition:background-color var(--s-d),color var(--s-d)}.nuit .s-duel .avec{background:color-mix(in srgb,var(--mur) 40%,#0b0e18);color:#fff3e2}
.s-duel .avec.objet{padding-right:clamp(120px,17vw,300px)}.s-duel-objet{position:absolute;right:clamp(8px,1.6vw,34px);bottom:clamp(14px,2vw,34px);top:clamp(14px,2vw,34px);width:clamp(96px,14vw,250px)}.s-duel-objet img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;object-position:50% 100%;filter:drop-shadow(0 14px 12px rgba(20,8,4,.3))}
@media (max-width:820px){.s-duel{grid-template-columns:1fr}.s-duel .sans{margin:0;border-radius:var(--r-img) var(--r-img) 0 0}.s-duel .avec{border-radius:0 0 var(--r-img) var(--r-img)}.s-duel .avec.objet{padding-right:clamp(24px,3vw,56px);padding-bottom:200px}.s-duel-objet{top:auto;height:170px;width:auto;left:24px;right:24px}}

/* la mise en route */
.s-etapes{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(var(--n,3),1fr);gap:clamp(20px,2.4vw,44px)}.s-etapes li{border-top:2px solid var(--encre);padding-top:18px}.s-etapes b{display:block;font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(46px,5vw,86px);line-height:.9;letter-spacing:var(--t-inter);margin-bottom:16px;color:var(--accent-texte)}.s-etapes p{color:var(--doux);margin-top:6px;max-width:40ch;text-wrap:pretty}
@media (max-width:820px){.s-etapes{grid-template-columns:1fr;gap:22px}.s-etapes li{display:grid;grid-template-columns:64px 1fr;column-gap:8px}.s-etapes b{grid-row:span 2;font-size:44px;margin:0}}

/* les moments : la vie autour, en vraies photos */
.s-moments{display:grid;grid-template-columns:repeat(12,1fr);gap:clamp(8px,1vw,18px)}.s-moments figure{margin:0;grid-column:span 4}.s-moments figure>span{display:block;overflow:hidden;border-radius:var(--r-img);aspect-ratio:4/5;background:var(--mur-clair)}.s-moments img{width:100%;height:100%;object-fit:cover}.s-moments figcaption{padding-top:12px;font-weight:560;line-height:1.35;text-wrap:pretty}
.s-moments.quatre figure:nth-child(1),.s-moments.quatre figure:nth-child(4){grid-column:span 7}.s-moments.quatre figure:nth-child(2),.s-moments.quatre figure:nth-child(3){grid-column:span 5}.s-moments.quatre figure>span{aspect-ratio:auto;height:clamp(300px,36vw,620px)}
@media (max-width:820px){.s-moments,.s-moments.quatre{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin-inline:calc(var(--s-gout)*-1);padding-inline:var(--s-gout);scroll-padding-inline:var(--s-gout);scrollbar-width:none}.s-moments::-webkit-scrollbar{display:none}.s-moments figure{flex:0 0 76%;scroll-snap-align:start}.s-moments.quatre figure>span{height:auto;aspect-ratio:4/5}}

/* la toise : toute la maison à la même échelle */
.s-toise{display:flex;align-items:end;justify-content:space-between;gap:2vw;height:clamp(300px,42vw,660px);border-bottom:2px solid var(--encre)}.s-toise a{flex:1;position:relative;height:calc(var(--h)*88%);display:flex;align-items:end;justify-content:center;min-width:0}.s-toise img{height:100%;width:auto;max-width:none;filter:drop-shadow(0 4px 3px rgba(20,20,30,.22))}.s-toise b{position:absolute;bottom:100%;left:0;right:0;text-align:center;font-weight:640;padding-bottom:10px;white-space:nowrap}
.s-toise-noms{display:flex;justify-content:space-between;gap:2vw;padding-top:15px}.s-toise-noms div{flex:1;text-align:center;line-height:1.35;font-size:16px;min-width:0}.s-toise-noms b{display:block;font-weight:640}.s-toise-noms span{color:var(--doux)}
@media (max-width:820px){.s-toise-defile{overflow-x:auto;margin-inline:calc(var(--s-gout)*-1);padding-inline:var(--s-gout);scrollbar-width:none}.s-toise-defile>div{min-width:620px}}

/* les lots de la maison, le journal, les questions */
.s-lots-maison{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,520px),1fr));gap:clamp(12px,1.4vw,24px)}.s-lot-maison{display:grid;grid-template-columns:1fr 1fr;background:var(--mur-pale);border-radius:var(--r-img);overflow:hidden;transition:background-color var(--s-d)}.s-lot-maison-images{position:relative;display:flex;align-items:end;justify-content:center;gap:6%;background:var(--mur);padding:26px 18px 0;min-height:300px;transition:background-color var(--s-d)}.nuit .s-lot-maison-images{background:color-mix(in srgb,var(--mur) 40%,#0b0e18)}.s-lot-maison-images img{max-height:300px;width:auto;max-width:46%;object-fit:contain;object-position:50% 100%;filter:drop-shadow(0 8px 8px rgba(20,8,4,.28));margin-bottom:22px}.s-lot-maison-images.photo{padding:0}.s-lot-maison-images.photo img{position:absolute;inset:0;width:100%;height:100%;max-width:none;max-height:none;object-fit:cover;filter:none;margin:0}
.s-lot-maison-texte{padding:clamp(20px,2vw,36px);display:flex;flex-direction:column;gap:12px}.s-lot-maison-texte ul{list-style:none;margin:0;padding:0}.s-lot-maison-texte li a{display:flex;justify-content:space-between;gap:14px;padding:10px 0;border-top:1px solid var(--ligne);text-decoration:none}.s-lot-maison-texte li a:hover{text-decoration:underline}.s-lot-total{display:flex;justify-content:space-between;font-weight:660;border-top:2px solid var(--encre);padding-top:12px;margin-top:auto}
@media (max-width:640px){.s-lot-maison{grid-template-columns:1fr}}
.s-articles{display:grid;grid-template-columns:repeat(3,1fr);gap:clamp(34px,3.4vw,60px) clamp(14px,1.6vw,28px);list-style:none;margin:0;padding:0}.s-article{position:relative}.s-article>span{display:block;aspect-ratio:3/2;overflow:hidden;border-radius:var(--r-img);background:var(--mur-clair)}.s-article img{width:100%;height:100%;object-fit:cover}.s-article h3{margin-top:15px}.s-article h3 a{text-decoration:none}.s-article h3 a:after{content:"";position:absolute;inset:0}.s-article:hover h3 a{text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:.16em}.s-article p{color:var(--doux);margin-top:7px;text-wrap:pretty}
@media (max-width:820px){.s-articles{grid-template-columns:1fr}}
.s-faq{display:grid;grid-template-columns:4fr 8fr;gap:clamp(24px,5vw,96px);align-items:start}.s-faq-aide{color:var(--doux);margin-top:16px;max-width:34ch}.s-faq .pli summary{font-size:clamp(17.5px,1.2vw,20px);font-weight:600}
@media (max-width:820px){.s-faq{grid-template-columns:1fr}}

/* l'appel final */
.s-final{position:relative;overflow:hidden;background:var(--mur);color:var(--sur-mur);min-height:min(80svh,780px);display:flex;align-items:end;transition:color var(--s-d)}.s-final>.s-paire{position:absolute;inset:0}.s-final>.s-paire>img{object-position:74% 50%}.s-final:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,color-mix(in srgb,var(--mur) 52%,transparent),transparent 60%)}.nuit .s-final{color:#fff3e2}.nuit .s-final:after{opacity:0}
.s-final.debout>.s-paire{left:46%}.s-final.debout>.s-paire>img{object-position:50% 50%}.s-final.debout:after{display:none}.s-final.debout .s-final-in>*{max-width:min(12em,40vw)}.s-final.debout .s-final-in p{max-width:min(40ch,38vw)}.s-final.debout .s-final-in>.actions{max-width:none}
.s-final-in{position:relative;z-index:2;padding-block:clamp(40px,6vw,100px);width:100%}.s-final-in>*{max-width:min(12em,56vw)}.s-final-in p{max-width:40ch;font-size:18px;font-weight:500;margin-top:14px}.s-final .final-note{color:inherit;opacity:.85;font-size:16px;font-weight:400}.s-final .actions{display:flex;flex-wrap:wrap;gap:12px;margin-top:26px;max-width:none}
@media (max-width:820px){.s-final{display:block;background:var(--fond);color:var(--encre);min-height:0}.nuit .s-final{color:var(--encre)}.s-final>.s-paire,.s-final.debout>.s-paire{position:relative;left:0;height:56svh}.s-final.debout .s-final-in>*,.s-final.debout .s-final-in p{max-width:none}.s-final:after{display:none}.s-final-in>*{max-width:none}.s-final .btn{width:100%}}

/* le pied : le nom de la marque, en très grand */
.pied.s-pied{background:var(--mur-fonce);color:#fff;border:0;padding:clamp(48px,5vw,84px) 0 0;margin-top:0;transition:background-color var(--s-d)}.nuit .pied.s-pied{background:color-mix(in srgb,var(--mur) 14%,#080a12)}
.s-pied-grille{display:grid;grid-template-columns:2fr repeat(var(--n,3),1fr);gap:34px clamp(20px,3vw,60px);font-size:16px;line-height:1.5}.s-pied-grille ul{list-style:none;margin:0;padding:0}.s-pied-grille li{margin:0}.s-pied-grille a{display:inline-block;padding:4px 0;text-decoration:none;opacity:.86}.s-pied-grille a:hover{opacity:1;text-decoration:underline;text-underline-offset:.22em}
.s-pied-t{font-weight:650;margin-bottom:8px}.s-pied-slogan{font-family:var(--f-titre);font-weight:var(--t-poids);font-size:clamp(21px,1.8vw,30px);line-height:1.14;letter-spacing:calc(var(--t-inter)*.7);max-width:17em;text-wrap:balance}
.s-pied-nom{display:block;font-family:var(--f-titre);font-weight:var(--t-poids);text-transform:var(--t-casse);font-variation-settings:var(--t-reglage);font-stretch:var(--t-etire);font-size:min(31vw,calc(158vw/var(--l,6)));line-height:.78;letter-spacing:-.055em;margin:clamp(40px,5vw,90px) 0 0 -.05em;white-space:nowrap;color:var(--mur);user-select:none;transition:color var(--s-d)}
.s-pied-nom.logo{margin-left:0;line-height:0}.s-pied-nom img{width:100%;height:auto;max-height:30vw;object-fit:contain;object-position:0 100%}.s-pied-nom.a-inverser img{filter:brightness(0) invert(1)}
.s-pied-bas{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 30px;font-size:15px;opacity:.8;padding:22px 0 26px}
@media (max-width:820px){.s-pied-grille{grid-template-columns:1fr 1fr}.s-pied-grille>:first-child{grid-column:1/-1}.barre.visible~.pied,.a-barre .s-pied-bas{padding-bottom:96px}}

/* dans le panier : ce qui va avec */
.s-avec{padding:14px 22px 4px;border-top:1px solid var(--ligne)}.s-avec>p{font-weight:640;margin-bottom:8px}.s-avec ul{list-style:none;margin:0;padding:0}.s-avec li{display:grid;grid-template-columns:58px 1fr auto;gap:13px;align-items:center;padding:6px 0;line-height:1.3;font-size:15.5px}.s-avec-image{display:grid;place-items:center;width:58px;height:64px;border-radius:min(var(--r-img),7px);overflow:hidden;background:var(--c,var(--mur-clair))}.s-avec-image img{width:100%;height:100%;object-fit:cover}.s-avec a{text-decoration:none;font-weight:600}.s-avec a:hover{text-decoration:underline;text-underline-offset:.2em}.s-avec small{display:block;font-size:15px;font-weight:400;color:var(--doux)}.s-avec .s-plus{position:static;min-height:42px;padding:0 13px;box-shadow:none;border:1.5px solid var(--ligne-forte);background:none;color:inherit;font-size:15px}.s-avec .s-plus:hover{background:var(--cta);color:var(--sur-cta);border-color:var(--cta)}.s-avec .s-plus svg{display:none}.s-avec .s-plus span{display:inline}a.s-plus{text-decoration:none!important}
/* la barre d'achat, avec le vrai produit */
.barre{padding-inline:var(--s-gout)}.barre-txt span{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* le tableau pour comparer */
.m-index-tete,.m-index-ligne{display:grid;grid-template-columns:76px minmax(0,2.2fr) minmax(0,1.3fr) minmax(0,1.6fr) minmax(0,1.5fr) 90px;gap:18px;align-items:center}.m-index-tete{padding-bottom:12px;border-bottom:2px solid var(--encre);font-weight:640}.m-index{margin:0;padding:0;list-style:none}.m-index li{border-bottom:1px solid var(--ligne-forte)}.m-index-ligne{padding:10px 0;text-decoration:none;line-height:1.35}.m-index-ligne:hover .m-index-nom{text-decoration:underline;text-underline-offset:.2em}.m-index-nom{font-weight:640}.m-index-prix{text-align:right;font-weight:640}.m-index-tete span:last-child{text-align:right}.m-index-apercu{position:relative;width:76px;height:84px;overflow:hidden;border-radius:min(var(--r-img),8px);background:var(--mur-clair)}.m-index-apercu img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.m-index-apercu.objet img,.m-index-apercu.packshot img{object-fit:contain;padding:7px}
@media (max-width:860px){.m-index-tete{display:none}.m-index-ligne{grid-template-columns:76px 1fr auto;column-gap:14px;row-gap:0}.m-index-apercu{grid-row:span 3}.m-index-nom{grid-column:2}.m-index-prix{grid-column:3;grid-row:1}.m-index-col{display:none}.m-index-mat,.m-index-dim{grid-column:2/-1;color:var(--doux);font-size:15.5px}}
/* les pages d'une maison */
.s-premiere{padding-top:0}.m-meta{font-size:16px;margin-top:10px}
.s-page-tete{padding-block:clamp(34px,4.4vw,80px) clamp(26px,3vw,50px);display:grid;grid-template-columns:7fr 5fr;gap:14px 48px;align-items:end}.s-page-tete .s-t1{font-size:clamp(38px,5.2vw,92px)}.s-page-tete p{color:var(--doux);font-size:18px;max-width:52ch;text-wrap:pretty}@media (max-width:820px){.s-page-tete{grid-template-columns:1fr}}
.s-fil{font-size:15.5px;color:var(--doux);padding-block:14px 18px}.s-fil ol{list-style:none;display:flex;flex-wrap:wrap;gap:4px 8px;margin:0;padding:0}.s-fil li+li:before{content:"/";margin-right:8px;opacity:.5}.s-fil a{text-decoration:none}.s-fil a:hover{text-decoration:underline;text-underline-offset:.2em}@media (max-width:640px){.m-piece .s-fil li:last-child{display:none}}
.s-note{font-size:14.5px;color:var(--doux);margin-top:18px}
@media (prefers-reduced-motion:reduce){@view-transition{navigation:none}}
`;
module.exports = { CSS: CSS.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\n{2,}/g, '\n') };
