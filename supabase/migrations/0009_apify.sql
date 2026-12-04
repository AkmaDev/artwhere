-- Sources lues via Apify (Eventbrite, publications de pages Facebook culturelles).
-- Accord de M. Codjo (04/12/2026) : collecte malgré les conditions d'utilisation d'Eventbrite et de Facebook,
-- exécutée par les serveurs d'Apify, avec un plafond de dépense mensuel.

-- Pages Facebook d'acteurs culturels, trouvées par la découverte (recherches Google) et rattachées à une zone.
create table if not exists fb_pages (
  id text primary key,
  url text not null unique,
  name text not null,
  city text not null,
  statut text not null default 'active' check (statut in ('active', 'inactive', 'refusee')),
  raison text,
  ajoutee_par text not null default 'decouverte' check (ajoutee_par in ('manuel', 'decouverte')),
  derniere_lecture timestamptz,
  derniere_publication timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists fb_pages_city on fb_pages (city) where statut = 'active';

-- Dernière lecture d'une source Apify pour une zone : une fois par jour au plus (la collecte tourne toutes les 3 h).
create table if not exists apify_lectures (
  source text not null,
  city text not null,
  lu_le timestamptz not null,
  primary key (source, city)
);

-- Tables internes à la collecte : accès réservé au service (aucune politique pour le public).
alter table fb_pages enable row level security;
alter table apify_lectures enable row level security;
