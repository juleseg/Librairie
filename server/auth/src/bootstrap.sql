-- Environnement « façon Neon » sur un Postgres nu (TrueNAS) : rôles de l'API, schéma des comptes,
-- auth.user_id(). Idempotent : rejoué à chaque démarrage du service de comptes.
-- Équivalent serveur de db/tests/00_stub_neon.sql (sans les comptes de test).
do $$ begin create role anonymous nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticator login noinherit; exception when duplicate_object then null; end $$;
grant anonymous, authenticated to authenticator;

create extension if not exists pgcrypto;

-- Comptes : mêmes tables et colonnes que Neon Auth (Better Auth), identifiants uuid.
create schema if not exists neon_auth;
create table if not exists neon_auth."user" (
  id              uuid primary key default gen_random_uuid(),
  name            text not null default '',
  email           text not null unique,
  "emailVerified" boolean not null default false,
  image           text,
  "createdAt"     timestamptz not null default now(),
  "updatedAt"     timestamptz not null default now()
);
create table if not exists neon_auth.session (
  id                     uuid primary key default gen_random_uuid(),
  "expiresAt"            timestamptz not null,
  token                  text not null unique,
  "createdAt"            timestamptz not null default now(),
  "updatedAt"            timestamptz not null default now(),
  "ipAddress"            text,
  "userAgent"            text,
  "userId"               uuid not null references neon_auth."user"(id) on delete cascade
);
create index if not exists session_user_idx on neon_auth.session ("userId");
create table if not exists neon_auth.account (
  id                      uuid primary key default gen_random_uuid(),
  "accountId"             text not null,
  "providerId"            text not null,
  "userId"                uuid not null references neon_auth."user"(id) on delete cascade,
  "accessToken"           text,
  "refreshToken"          text,
  "idToken"               text,
  "accessTokenExpiresAt"  timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  scope                   text,
  password                text,
  "createdAt"             timestamptz not null default now(),
  "updatedAt"             timestamptz not null default now()
);
create index if not exists account_user_idx on neon_auth.account ("userId");
create table if not exists neon_auth.verification (
  id           uuid primary key default gen_random_uuid(),
  identifier   text not null,
  value        text not null,
  "expiresAt"  timestamptz not null,
  "createdAt"  timestamptz not null default now(),
  "updatedAt"  timestamptz not null default now()
);
create index if not exists verification_identifier_idx on neon_auth.verification (identifier);
create table if not exists neon_auth.jwks (
  id            uuid primary key default gen_random_uuid(),
  "publicKey"   text not null,
  "privateKey"  text not null,
  "createdAt"   timestamptz not null default now(),
  "expiresAt"   timestamptz,
  alg           text,
  crv           text
);
-- Personne d'autre que le propriétaire (le service de comptes) ne lit ces tables directement.
revoke all on all tables in schema neon_auth from public, anonymous, authenticated;

-- auth.user_id() : comme pg_session_jwt sur Neon, le « sub » du JWT transmis par PostgREST.
create schema if not exists auth;
create or replace function auth.user_id() returns text language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub';
$$;

grant usage on schema public to anonymous, authenticated;

-- Suivi des migrations de db/migrations/ déjà appliquées.
create schema if not exists ops;
create table if not exists ops.schema_migrations (
  name        text primary key,
  applied_at  timestamptz not null default now()
);
