-- Simulation minimale de l'environnement Supabase pour tester les migrations sur un Postgres nu.
-- NE PAS appliquer sur Supabase : rôles et schéma auth y existent déjà.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (
  id                  uuid primary key default gen_random_uuid(),
  email               text,
  email_confirmed_at  timestamptz,
  raw_user_meta_data  jsonb default '{}'::jsonb
);
grant usage on schema public to anon, authenticated, service_role;
