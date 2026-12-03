-- 4. Invitations (Q-03)
-- Le propriétaire invite une adresse e-mail. La personne invitée, une fois connectée avec
-- cette adresse confirmée, voit l'invitation et l'accepte via accept_invitation(token).
-- Aucun e-mail n'est envoyé par la base : le front partage le lien contenant le token.
-- Validité : 14 jours.

create table public.invitations (
  id          uuid primary key default gen_random_uuid(),
  library_id  uuid not null references public.libraries (id) on delete cascade,
  email       text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  token       uuid not null unique default gen_random_uuid(),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  created_at  timestamptz not null default now()
);

create index invitations_library_id_idx on public.invitations (library_id);
create unique index invitations_one_pending_idx on public.invitations (library_id, email)
  where status = 'pending';

-- Adresse e-mail confirmée de l'utilisateur courant (null si non confirmée).
create or replace function private.current_user_email()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select lower(u.email)
  from auth.users u
  where u.id = private.current_user_id()
    and u.email_confirmed_at is not null;
$$;

revoke all on function private.current_user_email() from public;
grant execute on function private.current_user_email() to authenticated, service_role;

-- Droits
revoke all on public.invitations from public, anon, authenticated;
grant select, delete on public.invitations to authenticated;
grant insert (id, library_id, email) on public.invitations to authenticated;
grant update (status) on public.invitations to authenticated;
grant all on public.invitations to service_role;

-- RLS
alter table public.invitations enable row level security;

-- Le propriétaire voit les invitations de sa librairie ; l'invité voit celles reçues en attente.
create policy invitations_select on public.invitations for select to authenticated
  using (
    library_id in (select private.my_owned_library_ids())
    or (status = 'pending' and email = (select private.current_user_email()))
  );

create policy invitations_insert on public.invitations for insert to authenticated
  with check (library_id in (select private.my_owned_library_ids()) and status = 'pending');

-- Le propriétaire peut seulement révoquer.
create policy invitations_update on public.invitations for update to authenticated
  using (library_id in (select private.my_owned_library_ids()))
  with check (library_id in (select private.my_owned_library_ids()) and status = 'revoked');

create policy invitations_delete on public.invitations for delete to authenticated
  using (library_id in (select private.my_owned_library_ids()));

-- Acceptation : seule fonction appelable par l'API (POST /rest/v1/rpc/accept_invitation).
create or replace function public.accept_invitation(p_token uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user  uuid := private.current_user_id();
  v_email text := private.current_user_email();
  v_inv   public.invitations;
begin
  if v_user is null or v_email is null then
    raise exception 'Connexion avec une adresse e-mail confirmée requise' using errcode = '42501';
  end if;

  select * into v_inv
  from public.invitations
  where token = p_token
  for update;

  if not found
     or v_inv.status <> 'pending'
     or v_inv.email <> v_email
     or v_inv.created_at < now() - interval '14 days' then
    raise exception 'Invitation invalide ou expirée' using errcode = '42501';
  end if;

  insert into public.library_members (library_id, user_id, role)
  values (v_inv.library_id, v_user, 'member')
  on conflict (library_id, user_id) do nothing;

  update public.invitations set status = 'accepted' where id = v_inv.id;

  return v_inv.library_id;
end;
$$;

revoke all on function public.accept_invitation(uuid) from public, anon;
grant execute on function public.accept_invitation(uuid) to authenticated, service_role;
