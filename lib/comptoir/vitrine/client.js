// Le petit programme de la vitrine (le même pour toutes les boutiques, servi une fois et gardé en cache) : galerie,
// choix de la variante et du lot, panier, passage au paiement (Stripe Checkout, créé par la tour), dates de
// livraison, barre d'achat qui suit, pages merci, suivi, contact et rétractation (en deux
// temps : vérifier, puis « Confirmer la rétractation »). Aucune dépendance.
// Dans l'aperçu du Comptoir, les liens changent de page dans le cadre et rien ne part (ni paiement, ni message).
'use strict';
const crypto = require('crypto');

const JS = String.raw`(function(){"use strict";
var D={};try{D=JSON.parse(document.getElementById("cpt").textContent)}catch(e){}
var $=function(s,r){return(r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
var EUR=new Intl.NumberFormat("fr-FR",{style:"currency",currency:"EUR"});var RONDS=/(^|\s)d-architecture(\s|$)/.test(document.documentElement.className);var eur=function(x){var s=EUR.format(Math.round(x*100)/100);return RONDS?s.replace(/,00(?=[\s\u00a0\u202f]€)/,""):s};
var esc=function(x){return String(x==null?"":x).replace(/[&<>"']/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]})};
var reduit=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
var CLE="cpt:"+D.s+":panier";
function lire(){try{var x=JSON.parse(localStorage.getItem(CLE)||"[]");return Array.isArray(x)?x:[]}catch(e){return[]}}
function ecrire(p){try{localStorage.setItem(CLE,JSON.stringify(p))}catch(e){}}
/* mesure d'audience sans cookie ni identifiant : une vue (et d'où elle vient), un ajout au panier, un paiement commencé */
function mesure(ev){if(D.ap||!D.api||!navigator.sendBeacon)return;try{var q=location.search,src="";var m=q.match(/[?&]utm_source=([^&#]+)/);if(m)src=decodeURIComponent(m[1]);else if(/[?&](gclid|gbraid|wbraid)=/.test(q))src="google_ads";else if(/[?&]fbclid=/.test(q))src="meta_ads";else if(/[?&]ttclid=/.test(q))src="tiktok_ads";else if(document.referrer){try{var h=new URL(document.referrer).hostname;src=h===location.hostname?"interne":h}catch(e){}}navigator.sendBeacon(D.api,JSON.stringify({op:"vu",boutique:D.pr||D.s,ev:ev,page:D.pg||"accueil",src:src.slice(0,80)}))}catch(e){}}
mesure("vue");
function poster(op,corps){corps.op=op;corps.boutique=corps.boutique||D.s;return fetch(D.api,{method:"POST",headers:{"Content-Type":"text/plain;charset=UTF-8"},body:JSON.stringify(corps)}).then(function(r){return r.json().catch(function(){return{}}).then(function(j){if(!r.ok)throw new Error(j.erreur||"Le service ne répond pas, réessayez dans un instant.");return j})})}
/* en-tête collé */
var tete=$(".tete");function surDefil(){if(tete)tete.classList.toggle("colle",window.scrollY>12)}window.addEventListener("scroll",surDefil,{passive:true});surDefil();
/* dates de livraison */
function plusOuvres(d,n){var x=new Date(d.getTime());while(n>0){x.setDate(x.getDate()+1);var j=x.getDay();if(j!==0&&j!==6)n--}return x}
var JOUR=new Intl.DateTimeFormat("fr-FR",{weekday:"short",day:"numeric",month:"short"});
if(D.liv){var aj=new Date(),d1=plusOuvres(aj,D.liv.min),d2=plusOuvres(aj,D.liv.max);$$("[data-livraison]").forEach(function(el){el.innerHTML="Livraison estimée entre le <b>"+JOUR.format(d1)+"</b> et le <b>"+JOUR.format(d2)+"</b>"})}
if(D.liv){var jt=new Date(),COURT=new Intl.DateTimeFormat("fr-FR",{day:"numeric",month:"short"});$$("[data-jour]").forEach(function(el){var k=el.getAttribute("data-jour");if(k==="0")el.textContent="Aujourd'hui";else if(k==="prep"&&D.liv.pr!=null)el.textContent="Le "+COURT.format(plusOuvres(jt,Math.max(1,D.liv.pr)));else if(k==="liv")el.textContent="Entre le "+COURT.format(plusOuvres(jt,D.liv.min))+" et le "+COURT.format(plusOuvres(jt,D.liv.max))})}
/* l'interrupteur : la nuit tombe sur la page, les lampes s'allument ; le choix suit le visiteur de page en page */
var H=document.documentElement;function nuit(o,memo){H.classList.toggle("nuit",o);$$("[data-inter]").forEach(function(b){b.setAttribute("aria-pressed",o?"true":"false")});if(memo)try{sessionStorage.setItem("cpt:nuit",o?"1":"0")}catch(e){}}
if(H.classList.contains("s-lumiere")){try{if(sessionStorage.getItem("cpt:nuit")==="1"){H.classList.add("net");nuit(true);requestAnimationFrame(function(){requestAnimationFrame(function(){H.classList.remove("net")})})}}catch(e){}}
$$("[data-inter]").forEach(function(b){b.addEventListener("click",function(){nuit(!H.classList.contains("nuit"),true)})});
/* le menu du téléphone se ferme quand on choisit, ou quand on touche ailleurs */
$$(".s-menu").forEach(function(m){document.addEventListener("click",function(e){if(m.open&&(!m.contains(e.target)||(e.target.closest&&e.target.closest("nav a"))))m.open=false});m.addEventListener("keydown",function(e){if(e.key==="Escape")m.open=false})});
/* aperçu dans le Comptoir : les liens changent la page du cadre */
if(D.ap){document.addEventListener("click",function(ev){var a=ev.target.closest&&ev.target.closest("a[data-page]");if(!a){var x=ev.target.closest&&ev.target.closest("a[href]");if(x&&/^(\/|#$)/.test(x.getAttribute("href")||""))ev.preventDefault();return}ev.preventDefault();try{parent.postMessage({comptoir:"page",page:a.getAttribute("data-page"),ancre:a.getAttribute("data-ancre")||""},"*")}catch(e){}},true)}
/* galerie */
var piste=$(".galerie-piste"),vignettes=$$(".vignette"),points=$$(".galerie-points span");
function voir(i,doux){if(!piste)return;var v=piste.children[i];if(!v)return;
if(piste.scrollWidth>piste.clientWidth+8){piste.scrollTo({left:v.offsetLeft,behavior:doux&&!reduit?"smooth":"auto"});marquer(i);return}
var f=function(){Array.prototype.forEach.call(piste.children,function(c){c.classList.toggle("premiere",c===v&&i>0)})};if(document.startViewTransition&&doux&&!reduit)document.startViewTransition(f);else f();marquer(i)}
function marquer(i){vignettes.forEach(function(b,k){b.setAttribute("aria-current",k===i?"true":"false")});points.forEach(function(p,k){p.classList.toggle("actif",k===i)})}
vignettes.forEach(function(b,k){b.addEventListener("click",function(){voir(k,true)})});
/* le produit en 3D : la visionneuse s'ouvre au toucher, par-dessus la page (la galerie reste glissable), avec la
   réalité augmentée sur téléphone ; model-viewer est servi par la boutique et chargé seulement à ce moment-là */
var mvPret=null;function chargerMv(){if(!mvPret)mvPret=import(D.mv).then(function(){var C=customElements.get("model-viewer");if(C&&D.mo&&!C.meshoptDecoderLocation)C.meshoptDecoderLocation=D.mo});return mvPret}
function ouvrir3d(f,b){b.disabled=true;b.classList.add("charge");chargerMv().then(function(){var v=document.createElement("div");v.className="voile-3d";v.setAttribute("role","dialog");v.setAttribute("aria-modal","true");v.setAttribute("aria-label",f.getAttribute("data-alt")||"");var m=document.createElement("model-viewer");m.setAttribute("src",f.getAttribute("data-glb"));var u=f.getAttribute("data-usdz");if(u)m.setAttribute("ios-src",u);m.setAttribute("alt",f.getAttribute("data-alt")||"");["camera-controls","auto-rotate","ar"].forEach(function(a){m.setAttribute(a,"")});m.setAttribute("ar-modes","webxr scene-viewer quick-look");m.setAttribute("shadow-intensity","1");m.setAttribute("environment-image","neutral");m.setAttribute("touch-action","none");var img=$("img",f);if(img&&img.currentSrc)m.setAttribute("poster",img.currentSrc);var x=document.createElement("button");x.type="button";x.className="fermer-3d";x.setAttribute("aria-label","Fermer la vue 3D");x.textContent="\u00d7";v.appendChild(m);v.appendChild(x);document.body.appendChild(v);document.documentElement.classList.add("sans-defil");var esc=function(e){if(e.key==="Escape")fermer()};var fermer=function(){v.remove();document.documentElement.classList.remove("sans-defil");document.removeEventListener("keydown",esc);b.focus()};x.addEventListener("click",fermer);v.addEventListener("click",function(e){if(e.target===v)fermer()});document.addEventListener("keydown",esc);b.disabled=false;b.classList.remove("charge");x.focus()}).catch(function(){b.disabled=false;b.classList.remove("charge");b.lastChild.textContent="3D indisponible"})}
$$(".vue-3d").forEach(function(f){var b=$(".ouvrir-3d",f);if(!b||!D.mv)return;b.addEventListener("click",function(){ouvrir3d(f,b)})});
if(piste&&"IntersectionObserver" in window){var vio=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting&&e.intersectionRatio>.6){marquer(Array.prototype.indexOf.call(piste.children,e.target))}})},{root:piste,threshold:[.6]});Array.prototype.forEach.call(piste.children,function(c){vio.observe(c)})}
/* les films : chargés à l'approche, lus quand ils sont à l'écran (en boucle, sans le son), arrêtés sinon ; jamais lus
   seuls quand le visiteur demande moins d'animations ou économise ses données (son bouton les lance) ; mis en pause par
   le visiteur, ils le restent */
var eco=!!(navigator.connection&&navigator.connection.saveData);
$$(".film video").forEach(function(v){var f=v.parentNode,b=$("[data-film-bouton]",f),voulu=!reduit&&!eco;
function charger(){var s=v.getAttribute("data-src");if(s&&!v.getAttribute("src"))v.setAttribute("src",s)}
function etat(){if(!b)return;var lit=!v.paused;b.classList.toggle("lit",lit);b.setAttribute("aria-label",lit?"Mettre la vidéo en pause":"Lire la vidéo")}
function lire(){charger();var p=v.play();if(p&&p.catch)p.catch(function(){etat()})}
v.addEventListener("play",etat);v.addEventListener("pause",etat);v.addEventListener("playing",function(){v.classList.add("vit")});
if(b){b.hidden=false;b.addEventListener("click",function(ev){ev.stopPropagation();if(v.paused){voulu=true;lire()}else{voulu=false;v.pause()}})}
if("IntersectionObserver" in window){new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){charger();if(voulu&&e.intersectionRatio>=.5&&v.paused)lire()}else if(!v.paused)v.pause()})},{rootMargin:"200px 0px",threshold:[0,.5]}).observe(f)}else if(voulu)lire();etat()});
/* choix : variante, lot, quantité */
var form=$("#choix"),qteSeule=1;
function choix(){var v={};(D.var||[]).forEach(function(o,k){var r=form&&form.querySelector('input[name="v'+k+'"]:checked');v[o.o]=r?r.value:(o.v[0]&&o.v[0].n)});var lr=form&&form.querySelector('input[name="lot"]:checked');var q=lr?Number(lr.value):1;var lot=(D.lots||[]).filter(function(l){return l.q===q})[0]||(D.lots||[])[0]||{q:1,total:0};return{v:v,lot:lot,n:(D.lots||[]).length>1?1:qteSeule}}
var RUP=D.rup||[];function nc(x){return String(x==null?"":x).replace(/[|=]/g," ").replace(/\s+/g," ").trim()}
function cleV(v){return Object.keys(v).sort().map(function(k){return nc(k)+"="+nc(v[k])}).join("|")}
function epuise(c){return RUP.length>0&&RUP.indexOf(cleV((c||choix()).v))>=0}
var rupCle=null;
function majRupture(){if(!form||!RUP.length)return;var c=choix(),e=epuise(c),k=cleV(c.v),m=$("[data-rupture]",form);
if(m){var p=$("[data-rupture-texte]",m);if(e&&m.hidden&&p){var t=p.getAttribute("data-t")||p.textContent;p.setAttribute("data-t",t);p.textContent="";setTimeout(function(){p.textContent=t},40)}
m.hidden=!e;if(rupCle!==k){var o=$("[data-retour-sortie]",m);if(o)o.hidden=true}}
rupCle=k;$$('button[type="submit"],[data-direct]',form).forEach(function(b){b.disabled=e});$$("[data-ajouter]").forEach(function(b){b.disabled=e})}
/* (une option sans choix, la prise du pays par exemple, se dit avec son nom : « Prise EU », pas « EU » tout court) */
function libelle(c){var bouts=[];if(c.lot.q>1)bouts.push("Lot de "+c.lot.q);Object.keys(c.v).forEach(function(k){if(!c.v[k])return;var o=(D.var||[]).filter(function(x){return x.o===k})[0];bouts.push(o&&o.v.length<2?k+" "+c.v[k]:c.v[k])});return bouts.join(", ")}
function majChoix(){if(!form)return;var c=choix();var total=c.lot.total*c.n;$$("[data-prix]").forEach(function(el){el.textContent=eur(total)});var det=$("[data-prix-detail]");if(det){det.textContent=c.lot.q>1?"soit "+eur(c.lot.unit)+" l'unité":"";det.hidden=c.lot.q<2}var eco=$("[data-eco]");if(eco){eco.textContent=c.lot.eco>0?"Vous économisez "+eur(c.lot.eco):"";eco.hidden=!(c.lot.eco>0)}$$("[data-cta-prix]").forEach(function(el){el.textContent=eur(total)});(D.var||[]).forEach(function(o,k){var r=form.querySelector('input[name="v'+k+'"]:checked');var l=form.querySelector('[data-leg="'+k+'"]');if(l&&r)l.textContent=r.value});var bt=$(".barre-txt span");if(bt)bt.textContent=eur(total)+(libelle(c)?", "+libelle(c):"")}
if(form){form.addEventListener("change",function(ev){majChoix();majRupture();var t=ev.target;if(t&&t.name&&t.name.charAt(0)==="v"){var o=(D.var||[])[Number(t.name.slice(1))];var val=o&&o.v.filter(function(x){return x.n===t.value})[0];if(val&&val.i!=null){var j=val.i;if(piste)$$("[data-decale]",piste).map(function(x){return Array.prototype.indexOf.call(piste.children,x)}).sort(function(a,b){return a-b}).forEach(function(k){if(k>=0&&j>=k)j++});voir(j,true)}}});
$$("[data-qte]",form).forEach(function(b){b.addEventListener("click",function(){qteSeule=Math.max(1,Math.min(10,qteSeule+Number(b.getAttribute("data-qte"))));var o=$("[data-qte-val]",form);if(o)o.textContent=qteSeule;majChoix()})});majChoix();majRupture()}
/* panier */
var tiroir=$("#panier"),dernierFocus=null;
function cleDe(c){return JSON.stringify(D.pr?[D.pr,c.v,c.lot.q]:[c.v,c.lot.q])}
function compter(){var p=lire(),n=p.reduce(function(s,l){return s+l.n*l.q},0);$$(".compte").forEach(function(el){el.textContent=n;el.classList.toggle("plein",n>0)});return n}
function sousTotal(p){return p.reduce(function(s,l){return s+l.prix*l.n},0)}
function payantes(p){return(p||lire()).map(function(l){return l.liv||D.liv||null}).filter(function(x){return x&&!x.g})}
function seuilDe(p){return payantes(p).reduce(function(a,x){return Math.max(a,x.seuil||0)},0)}
function livraison(st,p){if(!D.liv)return 0;var pay=payantes(p);if(!pay.length)return 0;var s=seuilDe(p);if(s>0&&st>=s)return 0;return pay.reduce(function(a,x){return Math.max(a,x.prix||0)},0)}
function rendrePanier(){if(!tiroir)return;var p=lire(),ul=$(".panier-lignes",tiroir),vide=$(".panier-vide",tiroir),pied=$(".panier-pied",tiroir);ul.innerHTML="";vide.hidden=p.length>0;pied.hidden=!p.length;ul.hidden=!p.length;
p.forEach(function(l,k){var li=document.createElement("li");li.className="ligne";li.innerHTML='<img alt=""><div><div class="ligne-nom"></div><div class="ligne-detail"></div><div class="ligne-actions"><div class="quantite"><button type="button" aria-label="Retirer un" data-m="-1">−</button><output>'+l.n+'</output><button type="button" aria-label="Ajouter un" data-m="1">+</button></div><button type="button" class="ligne-retirer">Retirer</button></div></div><div class="ligne-prix">'+eur(l.prix*l.n)+'</div>';$("img",li).src=l.img||"";$(".ligne-nom",li).textContent=l.nom;$(".ligne-detail",li).textContent=l.lib||"";
$$("[data-m]",li).forEach(function(b){b.addEventListener("click",function(){var q=lire();if(!q[k])return;q[k].n=Math.max(0,Math.min(10,q[k].n+Number(b.getAttribute("data-m"))));if(!q[k].n)q.splice(k,1);ecrire(q);rendrePanier();compter()})});$(".ligne-retirer",li).addEventListener("click",function(){var q=lire();q.splice(k,1);ecrire(q);rendrePanier();compter()});ul.appendChild(li)});
var ax=$(".s-avec",tiroir);if(ax){var dedans=p.map(function(l){return l.p}),reste0=0;$$("[data-avec]",ax).forEach(function(x){x.hidden=dedans.indexOf(x.getAttribute("data-avec"))>=0;if(!x.hidden)reste0++});ax.hidden=!p.length||!reste0}
var st=sousTotal(p),liv=livraison(st,p),seuil=seuilDe(p);$("[data-sous-total]",tiroir).textContent=eur(st);var note=$(".panier-note",tiroir);if(note)note.textContent=!D.liv?"":liv>0?"Livraison : "+eur(liv)+", ajoutée au paiement.":"Livraison offerte.";
var prog=$(".progression",tiroir);if(prog){if(seuil>0){prog.hidden=false;var reste=seuil-st;$(".progression-txt",prog).textContent=reste>0?"Plus que "+eur(reste)+" pour la livraison offerte":"La livraison vous est offerte";$(".progression-barre i",prog).style.width=Math.min(100,st/seuil*100)+"%"}else prog.hidden=true}}
function ouvrir(){if(!tiroir)return;dernierFocus=document.activeElement;rendrePanier();tiroir.hidden=false;requestAnimationFrame(function(){tiroir.classList.add("ouvert")});document.documentElement.style.overflow="hidden";var f=$(".panier-tete button",tiroir);if(f)f.focus()}
function fermer(){if(!tiroir||tiroir.hidden)return;tiroir.classList.remove("ouvert");document.documentElement.style.overflow="";setTimeout(function(){tiroir.hidden=true},reduit?0:420);if(dernierFocus&&dernierFocus.focus)dernierFocus.focus()}
$$("[data-ouvrir-panier]").forEach(function(b){b.addEventListener("click",ouvrir)});
if(tiroir){$$("[data-fermer]",tiroir).forEach(function(b){b.addEventListener("click",fermer)});document.addEventListener("keydown",function(e){if(e.key==="Escape")fermer()})}
function voler(depuis){if(reduit||!depuis||!depuis.getBoundingClientRect)return;var cible=$(".tete .bouton-panier");if(!cible)return;var a=depuis.getBoundingClientRect(),b=cible.getBoundingClientRect();if(!a.width)return;var im=document.createElement("img");im.src=depuis.currentSrc||depuis.src;im.className="volant";var t=Math.min(a.width,a.height,220);im.style.width=t+"px";im.style.height=t+"px";im.style.left=a.left+(a.width-t)/2+"px";im.style.top=a.top+(a.height-t)/2+"px";document.body.appendChild(im);var dx=b.left+b.width/2-(a.left+a.width/2),dy=b.top+b.height/2-(a.top+a.height/2);var an=im.animate([{transform:"none",opacity:1},{transform:"translate("+dx+"px,"+dy+"px) scale(.12)",opacity:.6}],{duration:700,easing:"cubic-bezier(.5,0,.2,1)"});an.onfinish=function(){im.remove();cible.classList.remove("secoue");void cible.offsetWidth;cible.classList.add("secoue")}}
function ajouter(depuis,ouvrirApres){var c=choix();if(epuise(c))return;mesure("panier");var p=lire(),k=cleDe(c),l=p.filter(function(x){return x.k===k})[0];if(l)l.n=Math.min(10,l.n+c.n);else p.push({k:k,p:D.pr||undefined,liv:D.liv,v:c.v,q:c.lot.q,n:c.n,prix:c.lot.total,nom:D.p.nom,lib:libelle(c),img:(function(){var i=0;Object.keys(c.v).forEach(function(o){(D.var||[]).forEach(function(x){if(x.o===o)x.v.forEach(function(y){if(y.n===c.v[o]&&y.i!=null)i=y.i})})});return(D.imgs||[])[i]||D.p.img})()});ecrire(p);compter();var img=$(".galerie-piste .vue.premiere img")||$(".galerie-piste .vue img");voler(img);if(ouvrirApres!==false)setTimeout(ouvrir,reduit?0:520)}
if(form){form.addEventListener("submit",function(ev){ev.preventDefault();if(!D.v)return;var b=form.querySelector('button[type="submit"]');ajouter(b);if(b){b.classList.add("ajoute");setTimeout(function(){b.classList.remove("ajoute")},1600)}});
var direct=form.querySelector("[data-direct]");if(direct)direct.addEventListener("click",function(){if(!D.v)return;ajouter(direct,false);commander(direct)})}
$$("[data-ajouter]").forEach(function(b){b.addEventListener("click",function(){if(!D.v){var cible=$("#produit");if(cible)cible.scrollIntoView({behavior:reduit?"auto":"smooth"});return}ajouter(b)})});
$$("[data-rapide]").forEach(function(b){b.addEventListener("click",function(ev){ev.preventDefault();var x;try{x=JSON.parse(b.getAttribute("data-rapide"))}catch(e){return}if(!D.v)return;mesure("panier");var p=lire(),k=JSON.stringify([x.p,x.v,x.q]),l=p.filter(function(y){return y.k===k})[0];if(l)l.n=Math.min(10,l.n+1);else p.push({k:k,p:x.p,liv:x.liv,v:x.v,q:x.q,n:1,prix:x.prix,nom:x.nom,lib:x.lib,img:x.img});ecrire(p);compter();b.classList.add("ok");setTimeout(function(){b.classList.remove("ok")},1500);if(tiroir&&!tiroir.hidden)rendrePanier();else ouvrir()})});
function commander(bouton){var p=lire(),err=tiroir&&$(".panier-erreur",tiroir);if(!p.length)return;if(err)err.hidden=true;if(D.ap){if(err){err.textContent="Aperçu : le paiement s'ouvre sur la boutique en ligne.";err.hidden=false;ouvrir()}return}
var b=bouton||(tiroir&&$("[data-commander]",tiroir));if(b){b.classList.add("charge");b.disabled=true}mesure("paiement");
poster("commander",{lignes:p.map(function(l){var x={variante:l.v,lot:l.q,qte:l.n};if(l.p)x.p=l.p;return x})}).then(function(r){if(r.url){location.href=r.url}else throw new Error(r.erreur||"Le paiement ne s'ouvre pas, réessayez.")}).catch(function(e){if(b){b.classList.remove("charge");b.disabled=false}if(err){err.textContent=e.message;err.hidden=false}ouvrir()})}
if(tiroir){var cb=$("[data-commander]",tiroir);if(cb)cb.addEventListener("click",function(){commander(cb)})}
compter();if(/[?&]panier=1/.test(location.search))ouvrir();
/* barre d'achat qui suit (quand le bouton principal n'est plus à l'écran) */
var barre=$(".barre"),cta=form&&form.querySelector('button[type="submit"]');
if(barre&&cta&&"IntersectionObserver" in window){var vu=true,bas=false;var bio=new IntersectionObserver(function(es){es.forEach(function(e){vu=e.isIntersecting;bas=e.boundingClientRect.top<0;barre.classList.toggle("visible",!vu&&bas);barre.setAttribute("aria-hidden",(!(!vu&&bas)).toString())})});bio.observe(cta);var fin=$(".pied");if(fin){new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting)barre.classList.remove("visible");else if(!vu&&bas)barre.classList.add("visible")})}).observe(fin)}}
/* page merci */
var merci=$("[data-merci]");if(merci){var s=(location.search.match(/[?&]s=([^&]+)/)||[])[1];var zone=$("[data-recap]",merci);if(!s||D.ap){if(D.ap&&zone)zone.innerHTML='<p class="message ok">Aperçu : ici s\'affiche le récapitulatif de la commande, avec son numéro.</p>'}else{poster("confirmer",{session:decodeURIComponent(s)}).then(function(r){var c=r.commande;if(!c)throw new Error("Commande introuvable");ecrire([]);compter();var h='<p>Commande <strong>'+esc(c.numero)+'</strong>'+(c.email?', confirmation envoyée à <strong>'+esc(c.email)+'</strong>':'')+'.</p><div class="recap">';(c.lignes||[]).forEach(function(l){h+='<div class="ligne"><img alt="" src="'+esc(D.p.img||"")+'"><div><div class="ligne-nom"></div><div class="ligne-detail">'+esc(l.detail||"")+'</div></div><div class="ligne-prix">'+eur(l.total)+'</div></div>'});h+='</div><p style="margin-top:16px">Total payé : <strong>'+eur(c.montant)+'</strong>'+(c.livraison>0?' (livraison '+eur(c.livraison)+')':' (livraison offerte)')+'</p>';zone.innerHTML=h;$$(".ligne-nom",zone).forEach(function(el,k){el.textContent=(c.lignes[k]||{}).nom||D.p.nom})}).catch(function(e){if(zone)zone.innerHTML='<p class="message ko"></p>';var m=zone&&$(".message",zone);if(m)m.textContent="Votre paiement est bien passé si Stripe vous l'a confirmé. Le récapitulatif ne s'affiche pas ("+e.message+") : vous le recevez par email."})}}
/* formulaires : suivi et contact */
$$("form[data-op]").forEach(function(f){f.addEventListener("submit",function(ev){ev.preventDefault();var op=f.getAttribute("data-op"),sortie=$("[data-sortie]",f.parentNode)||$("[data-sortie]");var corps={};$$("input,textarea,select",f).forEach(function(i){if(i.name)corps[i.name]=i.value.trim()});var b=f.querySelector('button[type="submit"]');if(D.ap){if(sortie){sortie.className="message ok";sortie.textContent="Aperçu : rien n'est envoyé.";sortie.hidden=false}return}if(b){b.classList.add("charge");b.disabled=true}
poster(op,corps).then(function(r){if(b){b.classList.remove("charge");b.disabled=false}if(op==="contact"){f.reset();sortie.className="message ok";sortie.textContent="Message reçu. Nous vous répondons par email, en général sous 48 heures ouvrées.";sortie.hidden=false;return}var c=r.commande;var h='<ol class="frise">';(c.etapes||[]).forEach(function(e){h+='<li class="'+(e.fait?"fait":"")+'"><div><strong></strong><br><span></span></div></li>'});h+='</ol>';sortie.className="";sortie.innerHTML=h;$$(".frise li",sortie).forEach(function(li,k){var e=c.etapes[k];$("strong",li).textContent=e.nom;$("span",li).textContent=e.detail||""});if(c.suivi&&c.suivi.url){var a=document.createElement("a");a.href=c.suivi.url;a.target="_blank";a.rel="noopener";a.className="btn btn-second";a.textContent="Suivre le colis chez "+(c.suivi.transporteur||"le transporteur");sortie.appendChild(a)}if(c.pieces&&c.pieces.length){var pp=document.createElement("p");pp.className="pieces";pp.style.marginTop="18px";c.pieces.forEach(function(x){if(!(location.protocol==="http:"?/^https?:\/\//:/^https:\/\//).test(x.lien||""))return;if(pp.childNodes.length)pp.appendChild(document.createTextNode(" · "));var al=document.createElement("a");al.href=x.lien;al.rel="noopener";al.textContent=(x.type==="avoir"?"Avoir ":"Facture ")+x.numero+" (PDF)";pp.appendChild(al)});if(pp.childNodes.length)sortie.appendChild(pp)}
if(c.retractation){var pr=document.createElement("p");pr.className="message ok";pr.style.marginTop="18px";pr.textContent="Rétractation reçue "+c.retractation.recue+".";sortie.appendChild(pr)}else if(c.retractable){var pa=document.createElement("p");pa.style.marginTop="18px";var la=document.createElement("a");la.href=(D.base||"")+"retractation/?commande="+encodeURIComponent(c.numero);la.textContent="Renoncer au contrat ici";pa.appendChild(document.createTextNode("Vous changez d'avis ? "));pa.appendChild(la);sortie.appendChild(pa)}sortie.hidden=false}).catch(function(e){if(b){b.classList.remove("charge");b.disabled=false}sortie.className="message ko";sortie.textContent=e.message;sortie.hidden=false})})});
/* rétractation : vérifier, puis « Confirmer la rétractation » ; l'accusé de réception part par email */
var rf=$("form[data-retractation]");if(rf){var rv=$("[data-verifier]"),rs=$("[data-sortie]",rf.parentNode),rc=rv&&$("[data-confirmer]",rv),rx=rf.elements,rd=null;
var qn=(location.search.match(/[?&]commande=([A-Za-z]{3}-\d{4,6})(?:&|$)/)||[])[1];if(qn&&rx.numero&&!rx.numero.value)rx.numero.value=qn.toUpperCase();
var rmsg=function(cl,t){rs.className="message "+cl;rs.textContent=t;rs.hidden=false;try{rs.focus()}catch(e){}};
rf.addEventListener("submit",function(ev){ev.preventDefault();rs.hidden=true;var c={};$$("input,textarea",rf).forEach(function(i){if(i.name)c[i.name]=i.value.trim()});
if(c.nom.length<2){rmsg("ko","Indiquez vos nom et prénom.");rx.nom.focus();return}
if(c.numero.length<3){rmsg("ko","Indiquez le numéro de votre commande : il figure dans l'email de confirmation.");rx.numero.focus();return}
if(!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(c.email)){rmsg("ko","Votre email semble incomplet.");rx.email.focus();return}
rd=c;$$("[data-r]",rv).forEach(function(el){el.textContent=c[el.getAttribute("data-r")]||""});var lm=$("[data-r-ligne]",rv);if(lm)lm.hidden=!c.message;
rf.hidden=true;rv.hidden=false;var h=$("h2",rv);if(h)h.focus()});
$("[data-modifier]",rv).addEventListener("click",function(){rv.hidden=true;rf.hidden=false;rs.hidden=true;rx.nom.focus()});
rc.addEventListener("click",function(){if(!rd)return;if(D.ap){rmsg("ok","Aperçu : rien n'est envoyé.");return}rc.classList.add("charge");rc.disabled=true;
poster("retractation",{nom:rd.nom,numero:rd.numero,email:rd.email,message:rd.message,site:rd.site,confirme:true}).then(function(r){var x=r.retractation||{};rv.hidden=true;
var t=(x.deja?"Votre rétractation pour la commande "+x.numero+" est déjà enregistrée : reçue ":"C'est envoyé. Votre rétractation pour la commande "+x.numero+" a été reçue ")+x.recue+". ";
t+=x.accuse==="envoye"?"L'accusé de réception est parti vers "+x.email+" : gardez-le.":"L'accusé de réception part vers "+x.email+" dans les prochaines minutes.";
if(x.correspondance&&x.correspondance!=="commande")t+=" Nous ne retrouvons pas cette commande avec cet email : nous vérifions et revenons vers vous.";
rmsg("ok",t)}).catch(function(e){rc.classList.remove("charge");rc.disabled=false;rmsg("ko",e.message)})})}
/* retour en stock : « prévenez-moi » (un seul email, l'adresse est effacée ensuite) */
var bkB=form&&$("[data-retour]",form);if(bkB){var bkI=$("[data-retour-email]",bkB),bkBtn=$("[data-retour-envoyer]",bkB),bkO=$("[data-retour-sortie]",bkB),bkP=$("[data-retour-pot]",bkB);
var bkMsg=function(cl,t){bkO.className="message "+cl;bkO.textContent=t;bkO.hidden=false};
var bkEnv=function(){var em=(bkI.value||"").trim();if(!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(em)){bkMsg("ko","Cette adresse email n'a pas l'air complète.");bkI.focus();return}
if(D.ap){bkMsg("ok","Aperçu : rien n'est envoyé.");return}
bkBtn.disabled=true;poster("retour_stock",{boutique:D.pr||D.s,email:em,variante:choix().v,site:bkP?bkP.value:""}).then(function(){bkI.value="";bkMsg("ok","C'est noté : vous recevrez un email le jour du retour en stock, un seul.")}).catch(function(e){bkMsg("ko",e.message)}).then(function(){bkBtn.disabled=false})};
bkBtn.addEventListener("click",bkEnv);bkI.addEventListener("keydown",function(ev){if(ev.key==="Enter"){ev.preventDefault();bkEnv()}})}
/* avis : le lien personnel reçu par email ouvre le formulaire (un avis par commande, modifiable avec le même lien) */
var av=$("[data-avis]");if(av){var ar=(location.search.match(/[?&]a=([^&#]+)/)||[])[1];if(ar||D.ap){var af=$("form",av),as=$("[data-sortie]",av),ai=$("[data-avis-info]",av);
var amsg=function(cl,t){as.className="message "+cl;as.textContent=t;as.hidden=false;try{as.focus()}catch(e){}};av.hidden=false;
if(D.ap){ai.textContent="Aperçu : ici, le client arrive par le lien personnel de son email.";af.hidden=false;af.addEventListener("submit",function(ev){ev.preventDefault();amsg("ok","Aperçu : rien n'est envoyé.")})}
else{ar=decodeURIComponent(ar);poster("avis_lire",{ref:ar}).then(function(r){var x=r.avis||{};ai.textContent=x.produit+", "+x.experience;af.elements.auteur.value=x.auteur||"";af.elements.texte.value=x.texte||"";
if(x.note){var rd=af.querySelector('input[name="note"][value="'+x.note+'"]');if(rd)rd.checked=true}
if(x.statut==="refuse"&&x.motif)amsg("ko","Votre avis n'a pas été publié : il contient "+x.motif+". Vous pouvez le corriger ci-dessous, il sera relu.");else if(x.statut)amsg("ok","Vous avez déjà donné votre avis : vous pouvez le modifier ci-dessous.");
af.hidden=false}).catch(function(e){ai.textContent="";amsg("ko",e.message)});
af.addEventListener("submit",function(ev){ev.preventDefault();var n=af.querySelector('input[name="note"]:checked');
if(!n){amsg("ko","Choisissez une note, de 1 à 5 étoiles.");return}
if(!af.elements.accepte.checked){amsg("ko","Cochez la case pour accepter la publication de votre avis.");return}
var b=af.querySelector('button[type="submit"]');b.classList.add("charge");b.disabled=true;
poster("avis_deposer",{ref:ar,note:Number(n.value),texte:af.elements.texte.value,auteur:af.elements.auteur.value,accepte:true,site:af.elements.site.value}).then(function(r){af.hidden=true;
amsg("ok",r.avis&&r.avis.publie?"Merci ! Votre avis est publié : il apparaît sur la boutique dans quelques minutes.":"Merci ! Votre avis est bien reçu : il sera relu avant d'être publié.")}).catch(function(e){b.classList.remove("charge");b.disabled=false;amsg("ko",e.message)})})}}}
})();`;

const VERSION = crypto.createHash('sha1').update(JS).digest('hex').slice(0, 10);
module.exports = { JS, VERSION };
