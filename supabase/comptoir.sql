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
values ('comptoir', 'comptoir', false, 12582912, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
