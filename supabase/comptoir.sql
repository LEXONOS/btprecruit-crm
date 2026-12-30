-- Le Comptoir (/comptoir) : la machine à boutiques e-commerce de la tour. Une boutique = un produit (et ses
-- variantes), sa marque, sa direction artistique, ses textes, ses images et ses réglages de vente ; ses commandes
-- (payées par Stripe Checkout) et les messages de ses clients. Mêmes comptes que le studio (hq_createurs) : chaque
-- compte paie son IA avec sa clé, vend avec sa clé Stripe (celle de la tour pour le compte de Louis).
-- À jouer une fois dans le SQL Editor du projet Supabase de la tour (rejouable sans risque).

create table if not exists public.hq_boutiques (
  id bigint generated always as identity primary key,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$'),
  nom text not null default '',
  statut text not null default 'fabrication' check (statut in ('fabrication', 'prete', 'en_ligne', 'pause', 'archivee')),
  etape text not null default 'produit',            -- l'étape de la chaîne en cours (lib/comptoir/index.js, ETAPES)
  chaine jsonb not null default '{}'::jsonb,        -- { produit: { etat, le, cout, note, erreur, essais }, ... }
  source jsonb not null default '{}'::jsonb,        -- ce qui a été donné : lien, notes, photos déposées, page lue
  produit jsonb not null default '{}'::jsonb,       -- la fiche du produit (faits, caractéristiques, variantes)
  offre jsonb not null default '{}'::jsonb,         -- prix, lots, livraison, retours, angle, public
  marque jsonb not null default '{}'::jsonb,        -- nom, slogan, ton
  da jsonb not null default '{}'::jsonb,            -- direction artistique (lib/comptoir/directions.js)
  contenu jsonb not null default '{}'::jsonb,       -- tous les textes de la boutique
  images jsonb not null default '[]'::jsonb,        -- [{ sha, chemin, type, largeur, hauteur, taille, source, garde, role, alt }]
  reglages jsonb not null default '{}'::jsonb,      -- pays, livraison, retours, médiateur, ventes ouvertes
  controle jsonb not null default '{}'::jsonb,      -- la relecture (note, remarques) et les vérifications du code
  cout_usd numeric not null default 0,              -- l'IA dépensée pour cette boutique
  version int not null default 1,                   -- +1 à chaque changement publié
  modifie_le timestamptz,                           -- la dernière retouche (photos, textes, prix...)
  publie_le timestamptz,
  en_ligne_le timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_boutiques_compte on public.hq_boutiques (createur_id, id desc);
create index if not exists hq_boutiques_fabrication on public.hq_boutiques (statut) where statut = 'fabrication';
alter table public.hq_boutiques add column if not exists modifie_le timestamptz;
alter table public.hq_boutiques enable row level security;

create table if not exists public.hq_commandes (
  id bigint generated always as identity primary key,
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  numero text not null unique,                      -- ce que le client voit (ex. LUM-1001)
  session text unique,                              -- la session Stripe Checkout (cs_...), une commande par paiement
  statut text not null default 'payee' check (statut in ('payee', 'preparation', 'expediee', 'livree', 'remboursee', 'annulee')),
  test boolean not null default false,              -- payée avec une clé Stripe de test
  client jsonb not null default '{}'::jsonb,        -- { nom, email, telephone, adresse: { ligne1, ligne2, cp, ville, pays } }
  lignes jsonb not null default '[]'::jsonb,        -- [{ produit, variante, lot, quantite, prix_unitaire, total }]
  montant numeric not null default 0,               -- payé, en euros, livraison comprise
  livraison numeric not null default 0,
  devise text not null default 'eur',
  suivi jsonb not null default '{}'::jsonb,         -- { transporteur, numero, url, expediee_le }
  journal jsonb not null default '[]'::jsonb,
  note text,                                        -- une note de Louis sur la commande
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_commandes_boutique on public.hq_commandes (boutique_id, id desc);
create index if not exists hq_commandes_compte on public.hq_commandes (createur_id, id desc);
alter table public.hq_commandes add column if not exists note text;
alter table public.hq_commandes enable row level security;

create table if not exists public.hq_comptoir_messages (
  id bigint generated always as identity primary key,
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  email text not null,
  nom text,
  sujet text,
  texte text not null,
  commande text,                                    -- le numéro de commande donné par le client, s'il y en a un
  statut text not null default 'nouveau' check (statut in ('nouveau', 'lu', 'repondu', 'clos')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_messages_compte on public.hq_comptoir_messages (createur_id, id desc);
alter table public.hq_comptoir_messages enable row level security;

-- Les images des boutiques (photos du produit, déposées ou lues sur la page source) : un espace privé, lu par la tour
-- (liens signés pour l'aperçu, octets pour la publication). 12 Mo par fichier, images seulement.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('comptoir', 'comptoir', false, 12582912, array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;
-- les logos des boutiques sont en SVG (Recraft rend du vectoriel, le mot du logo est dessiné par la tour)
update storage.buckets set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'] where id = 'comptoir';

-- L'entreprise du Comptoir (17 décembre 2026) : le dossier de chaque boutique (études, marque, SEO, publicité, rapport),
-- ses guides (articles pour Google) et son identité (logo, charte) ; la mesure d'audience sans cookie (vues, ajouts au
-- panier, paiements commencés, d'où viennent les visiteurs), comptée par jour.
alter table public.hq_boutiques add column if not exists dossier jsonb not null default '{}'::jsonb;
alter table public.hq_boutiques add column if not exists guides jsonb not null default '[]'::jsonb;
alter table public.hq_boutiques add column if not exists identite jsonb not null default '{}'::jsonb;
create table if not exists public.hq_comptoir_stats (
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  jour date not null,
  compteurs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (boutique_id, jour)
);
alter table public.hq_comptoir_stats enable row level security;
create or replace function public.hq_comptoir_compter(p_boutique bigint, p_jour date, p_cles text[])
returns void language plpgsql security definer set search_path = public as $$
declare k text; c jsonb;
begin
  insert into public.hq_comptoir_stats (boutique_id, jour) values (p_boutique, p_jour) on conflict do nothing;
  select compteurs into c from public.hq_comptoir_stats where boutique_id = p_boutique and jour = p_jour for update;
  foreach k in array p_cles loop
    c := jsonb_set(coalesce(c, '{}'::jsonb), array[k], to_jsonb(coalesce((c ->> k)::int, 0) + 1), true);
  end loop;
  update public.hq_comptoir_stats set compteurs = c, updated_at = now() where boutique_id = p_boutique and jour = p_jour;
end $$;
revoke all on function public.hq_comptoir_compter(bigint, date, text[]) from public, anon, authenticated;
grant execute on function public.hq_comptoir_compter(bigint, date, text[]) to service_role;

-- Le radar d'Inès (17 décembre 2026) : les recherches de produits gagnants d'un compte (la demande, les produits trouvés
-- avec leurs chiffres et leur score, le coût), traitées par la page du Comptoir ou par le passage régulier.
create table if not exists public.hq_comptoir_idees (
  id bigint generated by default as identity primary key,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  statut text not null default 'attente',
  demande jsonb not null default '{}'::jsonb,
  resultat jsonb not null default '{}'::jsonb,
  cout_usd numeric not null default 0,
  erreur text,
  essais int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_idees_createur on public.hq_comptoir_idees (createur_id, created_at desc);
create index if not exists hq_comptoir_idees_statut on public.hq_comptoir_idees (statut);
alter table public.hq_comptoir_idees enable row level security;

-- Les pubs vidéo de Kenza (décembre 2026) : le plan, le tournage, les vidéos montées
alter table public.hq_boutiques add column if not exists videos jsonb not null default '{}'::jsonb;
-- l'espace « comptoir » reçoit aussi les vidéos montées (MP4) et leurs sous-titres ; 50 Mo par fichier
update storage.buckets
   set allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml', 'video/mp4', 'text/plain'],
       file_size_limit = 52428800
 where id = 'comptoir';

-- Le studio 3D du Comptoir : le modèle du vrai produit, ses rendus et le contrôle de fidélité (modele3d.js)
alter table public.hq_boutiques add column if not exists modele3d jsonb;
-- le stockage accepte aussi les modèles 3D (la fiche produit et sa version iPhone pour la réalité augmentée)
update storage.buckets
   set allowed_mime_types = (select array_agg(distinct t) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['model/gltf-binary', 'model/vnd.usdz+zip']) as t)
 where id = 'comptoir';

-- La rétractation en ligne (17 décembre 2026) : le lien « Renoncer au contrat ici » de chaque boutique, obligatoire
-- depuis le 19 juin 2026 (article L. 221-21 et D. 221-5 du Code de la consommation). Le client donne son nom, sa
-- commande et l'adresse où recevoir l'accusé, confirme, et reçoit aussitôt l'accusé de réception (contenu de la
-- déclaration, date et heure). Une déclaration par commande retrouvée ; une déclaration dont la commande n'est pas
-- retrouvée est gardée quand même (« à vérifier ») : on ne bloque jamais un client sur une faute de frappe.
create table if not exists public.hq_comptoir_retractations (
  id bigint generated always as identity primary key,
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  commande_id bigint references public.hq_commandes (id) on delete set null,
  numero text not null,                             -- la commande telle que le client l'a donnée
  nom text not null,
  email text not null,                              -- l'adresse où part l'accusé de réception
  message text,                                     -- ce que le client ajoute (facultatif)
  correspondance text not null default 'commande' check (correspondance in ('commande', 'email_different', 'introuvable')),
  statut text not null default 'recue' check (statut in ('recue', 'traitee')),
  recue_le timestamptz not null default now(),      -- la date et l'heure de l'envoi de la déclaration
  accuse_envoye_le timestamptz,
  accuse_erreur text,
  accuse_essais int not null default 0,
  journal jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists hq_comptoir_retractations_commande on public.hq_comptoir_retractations (commande_id) where commande_id is not null;
create index if not exists hq_comptoir_retractations_compte on public.hq_comptoir_retractations (createur_id, id desc);
create index if not exists hq_comptoir_retractations_accuse on public.hq_comptoir_retractations (recue_le) where accuse_envoye_le is null;
alter table public.hq_comptoir_retractations enable row level security;

-- Les vraies vidéos du produit (décembre 2026, lib/comptoir/equipe/rushes.js) : ce que Louis dépose (filmé lui-même ou
-- donné par son fournisseur), dérushé par l'usine (copie propre, scènes, planche) et regardé par Kenza
alter table public.hq_boutiques add column if not exists rushes jsonb;
-- le stockage accepte aussi les vidéos des iPhone (MOV)
update storage.buckets
   set allowed_mime_types = (select array_agg(distinct t) from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['video/mp4', 'video/quicktime']) as t)
 where id = 'comptoir';

-- Yann, les réseaux (décembre 2026, lib/comptoir/equipe/reseaux.js) : le réglage de la boutique (profil upload-post,
-- réseaux, heure), les textes de chaque pub par réseau, les publications programmées et sorties, leurs chiffres
alter table public.hq_boutiques add column if not exists reseaux jsonb;

-- Alma, le service client (décembre 2026, lib/comptoir/equipe/sav.js) : les messages d'un client et les réponses qu'on
-- lui fait se rangent en fils. Le premier message est la racine (fil vide) ; les suivants portent son identifiant.
alter table public.hq_comptoir_messages add column if not exists fil bigint references public.hq_comptoir_messages (id) on delete cascade;
alter table public.hq_comptoir_messages add column if not exists sens text not null default 'recu';          -- recu | envoye
alter table public.hq_comptoir_messages add column if not exists canal text not null default 'formulaire';   -- formulaire | email
alter table public.hq_comptoir_messages add column if not exists commande_id bigint;                         -- la commande retrouvée
alter table public.hq_comptoir_messages add column if not exists sav jsonb;                                  -- le tri et le brouillon d'Alma
alter table public.hq_comptoir_messages add column if not exists message_id text;                            -- l'identifiant de l'email (fil des réponses)
create index if not exists hq_comptoir_messages_fil on public.hq_comptoir_messages (fil, id);
create index if not exists hq_comptoir_messages_client on public.hq_comptoir_messages (boutique_id, email, id desc);

-- Sami, l'approvisionnement (18 décembre 2026) : le lien de la boutique avec la fiche du fournisseur (variantes,
-- correspondance, mode automatique et ses plafonds), et l'état de chaque commande chez le fournisseur (devis, commande,
-- paiement, suivi, coût réel). Deux colonnes en plus, rien d'autre ne change.
alter table public.hq_boutiques add column if not exists appro jsonb;
alter table public.hq_commandes add column if not exists appro jsonb;

-- Le pilotage (18 décembre 2026) : la publicité dépensée par boutique et par jour, saisie par Louis. Une colonne en plus.
alter table public.hq_boutiques add column if not exists pilotage jsonb;

-- Le client prévenu d'un retard (18 décembre 2026) : la date de l'email qui lui dit que sa commande a dépassé la date
-- promise. Un seul email par commande. Une colonne en plus.
alter table public.hq_commandes add column if not exists retard_prevenu_le timestamptz;

-- Le remboursement par Stripe (18 décembre 2026) : ce qui a été payé et rendu pour chaque commande (la liste des
-- remboursements lue chez Stripe, celui qui est en cours). Une colonne en plus.
alter table public.hq_commandes add column if not exists remboursement jsonb;

-- Les avis des clients (18 décembre 2026) : un avis par commande (achat vérifié), demandé par email après la livraison.
-- La ligne naît à la demande (statut « demande »), reçoit la note et le texte au dépôt, puis vit sa vie : publiée,
-- retenue pour lecture, refusée avec un motif. Le vendeur peut y répondre en public.
create table if not exists public.hq_comptoir_avis (
  id bigint generated always as identity primary key,
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  commande_id bigint not null unique references public.hq_commandes (id) on delete cascade,
  statut text not null default 'demande' check (statut in ('demande', 'publie', 'a_verifier', 'refuse')),
  note smallint check (note between 1 and 5),
  texte text,
  auteur text,                                      -- le nom affiché (« Léa D. »)
  signal text,                                      -- ce que le contrôle automatique a relevé
  motif text,                                       -- le motif du refus (liste fermée, dit au client)
  experience_le timestamptz,                        -- la livraison (sinon la commande)
  experience text,                                  -- « livraison » ou « commande » : ce que dit cette date
  demande_le timestamptz,
  depose_le timestamptz,
  modifie_le timestamptz,
  publie_le timestamptz,
  reponse text,                                     -- la réponse publique de la boutique
  reponse_le timestamptz,
  journal jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_avis_boutique on public.hq_comptoir_avis (boutique_id, statut, publie_le desc);
create index if not exists hq_comptoir_avis_compte on public.hq_comptoir_avis (createur_id, updated_at desc);
alter table public.hq_comptoir_avis enable row level security;

-- Le retour en stock (18 décembre 2026) : devant une option en rupture, le client laisse son adresse pour recevoir UN
-- email le jour où elle revient. L'adresse est effacée dès l'envoi (il ne reste qu'un compte), ou au bout de 90 jours.
-- « marque » rend la demande unique par boutique, option et adresse, sans que l'adresse y soit lisible.
create table if not exists public.hq_comptoir_retour_stock (
  id bigint generated always as identity primary key,
  boutique_id bigint not null references public.hq_boutiques (id) on delete cascade,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  email text,                                       -- effacée dès que l'email est parti
  cle text not null default '',                     -- l'option attendue (« Couleur=Crème »), vide pour un produit sans option
  detail text,                                      -- la même, lisible (« Couleur : Crème »)
  marque text unique,                               -- une demande par boutique, option et adresse
  statut text not null default 'attente' check (statut in ('attente', 'prevenu')),
  prevenu_le timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_retour_stock_boutique on public.hq_comptoir_retour_stock (boutique_id, statut, created_at);
alter table public.hq_comptoir_retour_stock enable row level security;

-- Le client mystère (18 décembre 2026) : ce que Rose a vu à sa dernière visite de la boutique en ligne (les points
-- contrôlés, l'état, la réparation demandée, un état par jour sur 30 jours). Une colonne en plus.
alter table public.hq_boutiques add column if not exists visite jsonb;

-- Le relevé Stripe (18 décembre 2026) : ce que Stripe sait du paiement de chaque commande (ses frais réels, son niveau
-- de risque, le litige bancaire s'il y en a un, avec son échéance). Une colonne en plus.
alter table public.hq_commandes add column if not exists paiement jsonb;

-- Les factures et les avoirs (18 décembre 2026) : une facture par commande payée (une vente à distance en demande
-- une), un avoir par remboursement parti. La suite des numéros est chronologique et continue, par compte, par type et
-- par année (« cle »). Le contenu est figé à l'émission. Une pièce se garde 10 ans : elle survit à sa commande, à sa
-- boutique et à son compte (les liens passent à vide, la pièce reste).
create table if not exists public.hq_comptoir_factures (
  id bigint generated always as identity primary key,
  createur_id bigint references public.hq_createurs (id) on delete set null,
  boutique_id bigint references public.hq_boutiques (id) on delete set null,
  commande_id bigint references public.hq_commandes (id) on delete set null,
  type text not null check (type in ('facture', 'avoir')),
  annee int not null,
  rang int not null,
  numero text not null,                             -- FW2026-0001, AW2026-0001
  cle text not null unique,                         -- « compte:type:année:rang » : jamais deux pièces au même numéro
  source text not null unique,                      -- « c:<commande> » ou « r:<remboursement> » : une pièce par fait
  emise_le timestamptz not null default now(),
  montant numeric(12, 2) not null,
  contenu jsonb not null,                           -- le vendeur, le client, les lignes, les montants, tels qu'émis
  created_at timestamptz not null default now()
);
create index if not exists hq_comptoir_factures_commande on public.hq_comptoir_factures (commande_id);
create index if not exists hq_comptoir_factures_compte on public.hq_comptoir_factures (createur_id, type, annee, rang desc);
alter table public.hq_comptoir_factures enable row level security;

-- La confirmation de commande ne se perd pas (18 décembre 2026) : l'état de l'email de confirmation de chaque commande
-- ({ le } quand il est parti ; { essais, erreur, dernier_le } tant qu'il échoue). Le passage régulier le reprend.
alter table public.hq_commandes add column if not exists confirmation jsonb;
-- et l'email « votre commande est partie » : même suivi ({ le } une fois parti ; { essais, erreur, dernier_le } tant qu'il échoue)
alter table public.hq_commandes add column if not exists expedition jsonb;

-- Le studio photo du Comptoir (19 décembre 2026) : le vrai produit mis en scène par Iris (photos.js). Le plan, l'état de
-- chaque image (envoyée, revenue, contrôlée, gardée ou écartée), ce qui a été dépensé ; les images gardées vont dans
-- images, marquées genere et studio.
alter table public.hq_boutiques add column if not exists studio_photo jsonb;

-- Les plateaux (29 décembre 2026) : le vrai produit détouré et posé dans un décor de studio rendu par l'usine
-- (equipe/plateaux.js). Le plan, l'état de l'usine, le produit détouré, ses détails montrés du doigt, ses vraies cotes ;
-- les vues vont dans images, marquées plateau, et les photos d'ambiance (ambiance.js) marquées ambiance.
alter table public.hq_boutiques add column if not exists plateau jsonb;

-- Les maisons (19 décembre 2026) : une boutique de secteur et ses produits. Une maison (genre « maison ») porte la
-- marque, la charte, l'accueil, les pages communes et les commandes ; chacun de ses produits est une boutique ordinaire
-- (maison_id), classée par potentiel (rang), qui prend la marque de sa maison.
alter table public.hq_boutiques add column if not exists genre text not null default 'produit';
alter table public.hq_boutiques add column if not exists maison_id bigint references public.hq_boutiques (id) on delete set null;
alter table public.hq_boutiques add column if not exists rang int;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'hq_boutiques_genre_check') then
    alter table public.hq_boutiques add constraint hq_boutiques_genre_check check (genre in ('produit', 'maison'));
  end if;
end $$;
create index if not exists hq_boutiques_maison on public.hq_boutiques (maison_id) where maison_id is not null;

-- Les fournisseurs, après la vente (19 décembre 2026) : la réclamation ouverte chez CJ sur une commande (un produit
-- abîmé, manquant, faux, jamais arrivé : la raison, ce qui est demandé, le fil du support de CJ, sa décision), et les
-- échantillons que Louis se fait livrer (la commande chez CJ, payée sur son clic, et son suivi).
alter table public.hq_commandes add column if not exists reclamation jsonb;
create table if not exists public.hq_comptoir_echantillons (
  id bigint generated always as identity primary key,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  boutique_id bigint references public.hq_boutiques (id) on delete set null,
  etat text not null default 'creation' check (etat in ('creation', 'a_payer', 'paiement', 'payee', 'expediee', 'livree', 'annulee', 'erreur')),
  adresse jsonb not null,                           -- où le livrer (celle du vendeur, ou une autre que Louis tape)
  lignes jsonb not null default '[]'::jsonb,        -- [{ vid, nom, quantite }]
  devis jsonb,                                      -- le prix vu par Louis avant de commander (produit, port, total)
  cj jsonb not null default '{}'::jsonb,            -- la commande chez CJ : numéro, code, envoi, paiement, montant, suivi
  erreur text,
  journal jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_echantillons_compte on public.hq_comptoir_echantillons (createur_id, id desc);
create index if not exists hq_comptoir_echantillons_boutique on public.hq_comptoir_echantillons (boutique_id, id desc);
alter table public.hq_comptoir_echantillons enable row level security;

-- Les produits absents du catalogue, cherchés par CJ (21 décembre 2026, recherches-cj.js) : la demande (le nom, l'image,
-- la page vue ailleurs, le prix visé), le numéro de CJ, et ce qu'il a trouvé (la fiche du catalogue) ou pourquoi pas.
create table if not exists public.hq_comptoir_sourcing (
  id bigint generated by default as identity primary key,
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  cj_id text not null,
  statut text not null default 'en_cours' check (statut in ('en_cours', 'trouve', 'echec')),
  nom text not null,
  image text not null,
  lien text,
  remarque text,
  prix_usd numeric,
  similaire boolean not null default true,
  origine jsonb not null default '{}'::jsonb,       -- d'où vient la demande (le catalogue, une idée du radar, le bureau des tendances)
  pid text,                                         -- la fiche du catalogue CJ, une fois trouvée
  resultat jsonb not null default '{}'::jsonb,      -- le numéro de CJ, son statut, la raison d'un échec
  verifie_le timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_comptoir_sourcing_compte on public.hq_comptoir_sourcing (createur_id, id desc);
create index if not exists hq_comptoir_sourcing_statut on public.hq_comptoir_sourcing (statut) where statut = 'en_cours';
alter table public.hq_comptoir_sourcing enable row level security;
