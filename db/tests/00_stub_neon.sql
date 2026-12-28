-- Simulation minimale de l'environnement Neon (Neon Auth + Data API) pour tester les migrations
-- sur un Postgres nu, en local. NE PAS appliquer sur Neon : rôles, schémas auth et neon_auth y existent déjà.
do $$ begin create role anonymous nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;

-- Table des comptes de Neon Auth (colonnes utilisées par le schéma uniquement).
create schema neon_auth;
create table neon_auth."user" (
  id              uuid primary key default gen_random_uuid(),
  name            text not null default '',
  email           text not null,
  "emailVerified" boolean not null default false
);

-- Comptes reliés (Better Auth) : colonnes utilisées par les amis communs (0.26.0).
create table neon_auth.account (
  id           uuid primary key default gen_random_uuid(),
  "accountId"  text not null,
  "providerId" text not null,
  "userId"     uuid not null references neon_auth."user" (id) on delete cascade,
  "createdAt"  timestamptz not null default now()
);

-- auth.user_id() : sur Neon, fournie par pg_session_jwt ; renvoie le « sub » du JWT en texte.
-- Comme sur Neon, authenticated n'a pas USAGE sur le schéma auth.
create schema auth;
create function auth.user_id() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub';
$$;

grant usage on schema public to anonymous, authenticated;

-- Comptes de test (sur Neon : créés par Neon Auth, voir DATABASE.md § Tests).
insert into neon_auth."user" (email, name, "emailVerified") values
  ('a@test.invalid', 'A', true),
  ('b@test.invalid', 'B', true),
  ('c@test.invalid', 'C', false);
