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
