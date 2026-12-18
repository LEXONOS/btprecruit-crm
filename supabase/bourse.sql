-- La Bourse (/bourse) : la salle des marchés de la tour. Une machine de trading au comptant sur Binance (paires en
-- euros), qui réinvestit tout ce qu'elle gagne. Une salle par compte (le compte de Louis), en simulation (le vrai
-- marché, de l'argent fictif) ou en réel (sa clé Binance, chiffrée dans hq_createurs.secrets, jamais ici).
-- À jouer une fois dans le SQL Editor du projet Supabase de la tour (rejouable sans risque).

create table if not exists public.hq_bourse (
  id bigint generated always as identity primary key,
  createur_id bigint not null unique references public.hq_createurs (id) on delete cascade,
  mode text not null default 'simulation' check (mode in ('simulation', 'reel')),
  actif boolean not null default true,              -- la machine tourne (false : en pause, les positions restent gérées)
  etat jsonb not null default '{}'::jsonb,          -- l'état du moteur (lib/bourse/moteur.js) : caisse, positions, mémoire, journal
  banc jsonb not null default '{}'::jsonb,          -- le dernier banc d'essai : mesures et courbe allégée
  battement jsonb not null default '{}'::jsonb,     -- le dernier passage : heure, durée, ce qui a été relevé, les erreurs
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hq_bourse enable row level security;

-- Chaque position fermée, telle qu'elle s'est passée (frais compris)
create table if not exists public.hq_bourse_positions (
  id text primary key,                              -- l'identifiant de la position et le compte (p…:12)
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  mode text not null check (mode in ('simulation', 'reel')),
  paire text not null,
  ouverte_le timestamptz not null,
  fermee_le timestamptz not null,
  entree numeric not null,
  sortie numeric not null,
  quantite numeric not null,
  cout numeric not null,                            -- euros dépensés à l'achat, frais compris
  produit numeric not null,                         -- euros reçus à la vente, frais déduits
  pnl numeric not null,
  r numeric,                                        -- le résultat en multiple du risque pris
  frais numeric not null default 0,
  raison text not null,                             -- stop, stop_securise, stop_suiveur, cible, signal, regime, temps, disjoncteur, manuel
  details jsonb not null default '{}'::jsonb,       -- conviction et avis des bureaux à l'entrée, phase, ordres Binance
  created_at timestamptz not null default now()
);
create index if not exists hq_bourse_positions_compte on public.hq_bourse_positions (createur_id, fermee_le desc);
alter table public.hq_bourse_positions enable row level security;

-- Le capital à chaque passage (la courbe des intérêts composés)
create table if not exists public.hq_bourse_courbe (
  createur_id bigint not null references public.hq_createurs (id) on delete cascade,
  le timestamptz not null,
  mode text not null check (mode in ('simulation', 'reel')),
  capital numeric not null,
  caisse numeric not null,
  primary key (createur_id, le)
);
alter table public.hq_bourse_courbe enable row level security;

-- La veille (déc. 2026) : les titres des rédactions pros, les annonces de Binance, et une ligne « etat » (dérivés,
-- peur et avidité, calendrier américain, santé des sources). Relevée par le cron, lue par la page, le sprint et le
-- stratège IA. Rien de personnel : des informations publiques.
create table if not exists public.hq_bourse_veille (
  cle text primary key,                             -- la source et l'empreinte de l'adresse (coindesk:3f2a…), ou « etat »
  genre text not null check (genre in ('actu', 'annonce', 'etat')),
  source text not null,
  titre text not null,
  lien text,
  paires text[] not null default '{}',              -- les paires en euros dont le titre parle (BTCEUR…)
  ton smallint not null default 0,                  -- -1 négatif, 0 neutre, 1 positif (lu sur les mots du titre)
  poids real not null default 0,                    -- l'importance (source, paires citées, gravité)
  publie_le timestamptz not null default now(),
  donnees jsonb not null default '{}'::jsonb,       -- grave, macro, mots ; pour « etat » : tout l'état de la veille
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists hq_bourse_veille_recents on public.hq_bourse_veille (genre, publie_le desc);
alter table public.hq_bourse_veille enable row level security;

-- L'ombre : le capital de la même salle sans l'IA, sur la même courbe
alter table public.hq_bourse_courbe add column if not exists ombre numeric;
