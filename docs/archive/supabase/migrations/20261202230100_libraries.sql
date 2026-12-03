-- 1. Librairies et membres (Q-03 : librairies privées + invitation d'un autre compte)

create table public.libraries (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(trim(name)) between 1 and 100),
  created_by  uuid default private.current_user_id() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table public.library_members (
  library_id  uuid not null references public.libraries (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        text not null default 'member' check (role in ('owner', 'member')),
  created_at  timestamptz not null default now(),
  primary key (library_id, user_id)
);

create index libraries_created_by_idx on public.libraries (created_by);
create index library_members_user_id_idx on public.library_members (user_id);

-- Fonctions d'aide (SECURITY DEFINER : lisent library_members sans repasser par la RLS,
-- ce qui évite la récursion des règles). Rangées dans « private », donc hors API.

create or replace function private.my_library_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.library_id
  from public.library_members m
  where m.user_id = private.current_user_id();
$$;

create or replace function private.my_owned_library_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.library_id
  from public.library_members m
  where m.user_id = private.current_user_id()
    and m.role = 'owner';
$$;

revoke all on function private.my_library_ids() from public;
revoke all on function private.my_owned_library_ids() from public;
grant execute on function private.my_library_ids() to authenticated, service_role;
grant execute on function private.my_owned_library_ids() to authenticated, service_role;

-- À la création d'une librairie, son créateur en devient propriétaire.
create or replace function private.add_library_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.created_by is not null then
    insert into public.library_members (library_id, user_id, role)
    values (new.id, new.created_by, 'owner')
    on conflict (library_id, user_id) do update set role = 'owner';
  end if;
  return new;
end;
$$;

revoke all on function private.add_library_owner() from public;

create trigger libraries_add_owner
  after insert on public.libraries
  for each row execute function private.add_library_owner();

-- Droits : rien pour anon ; colonnes précises pour authenticated.
revoke all on public.libraries from public, anon, authenticated;
revoke all on public.library_members from public, anon, authenticated;

grant select, delete on public.libraries to authenticated;
grant insert (id, name) on public.libraries to authenticated;
grant update (name) on public.libraries to authenticated;
grant all on public.libraries to service_role;

-- Pas d'INSERT direct dans library_members : uniquement via le trigger ci-dessus
-- ou la fonction accept_invitation().
grant select, delete on public.library_members to authenticated;
grant update (role) on public.library_members to authenticated;
grant all on public.library_members to service_role;

-- RLS
alter table public.libraries enable row level security;
alter table public.library_members enable row level security;

-- Le créateur voit sa librairie tout de suite (le lien owner n'existe qu'en fin d'INSERT).
create policy libraries_select on public.libraries
  for select to authenticated
  using (
    id in (select private.my_library_ids())
    or created_by = (select private.current_user_id())
  );

create policy libraries_insert on public.libraries
  for insert to authenticated
  with check (created_by = (select private.current_user_id()));

create policy libraries_update on public.libraries
  for update to authenticated
  using (id in (select private.my_owned_library_ids()))
  with check (id in (select private.my_owned_library_ids()));

create policy libraries_delete on public.libraries
  for delete to authenticated
  using (id in (select private.my_owned_library_ids()));

create policy library_members_select on public.library_members
  for select to authenticated
  using (library_id in (select private.my_library_ids()));

create policy library_members_update on public.library_members
  for update to authenticated
  using (library_id in (select private.my_owned_library_ids()))
  with check (library_id in (select private.my_owned_library_ids()));

-- Le propriétaire retire un membre ; un membre peut quitter la librairie.
create policy library_members_delete on public.library_members
  for delete to authenticated
  using (
    library_id in (select private.my_owned_library_ids())
    or user_id = (select private.current_user_id())
  );
