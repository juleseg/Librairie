-- 0. Fonctions communes
-- Schéma « private » : non exposé par l'API, contient les fonctions d'aide des règles RLS.
-- current_user_id() est le SEUL point qui lit l'identité de l'utilisateur.
-- Elle lit la convention PostgREST (request.jwt.claims), identique à auth.uid() de Supabase,
-- mais sans dépendre du schéma auth : réutilisable derrière n'importe quel PostgREST.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

create or replace function private.current_user_id()
returns uuid
language sql
stable
set search_path = ''
as $$
  select nullif(
    coalesce(
      nullif(current_setting('request.jwt.claim.sub', true), ''),
      (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
    ),
    ''
  )::uuid;
$$;

revoke all on function private.current_user_id() from public;
grant execute on function private.current_user_id() to authenticated, service_role;

-- Remplit sort_order automatiquement (ordre de création, Q-02) quand il n'est pas fourni.
-- Argument du trigger : nom de la colonne parente (ex. 'library_id').
create or replace function private.set_sort_order()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  parent_value uuid;
begin
  if new.sort_order is null then
    parent_value := (to_jsonb(new) ->> tg_argv[0])::uuid;
    execute format(
      'select coalesce(max(sort_order), 0) + 1 from %I.%I where %I = $1',
      tg_table_schema, tg_table_name, tg_argv[0]
    )
    into new.sort_order
    using parent_value;
  end if;
  return new;
end;
$$;

revoke all on function private.set_sort_order() from public;
grant execute on function private.set_sort_order() to authenticated, service_role;
