-- 9. Partage d'une librairie entre comptes (étape 8, D-032 à D-034)
--
-- Les tables existent depuis l'étape 2 (library_members, invitations) ; cette migration ajoute
-- ce qu'il faut à l'appli pour inviter, rejoindre, quitter et choisir sa librairie :
--   1. une librairie garde toujours au moins un propriétaire (trigger) ; les rôles ne se modifient plus ;
--   2. invitations : statut « declined » (refusée par l'invité) ;
--   3. fonctions appelées par l'appli (POST <Data API>/rpc/<nom>) :
--      my_libraries(), library_members_list(), create_invitation(), invitation_info(),
--      my_invitations(), accept_invitation() (messages précisés), decline_invitation(),
--      leave_library(), remove_member().
-- Les erreurs commencent par un code stable (« already_member: … ») que l'appli traduit.
-- Rien ne change pour la version publiée : elle n'utilise que ensure_personal_library().

-- 1. Toujours un propriétaire ------------------------------------------------------------------
-- Le propriétaire ne peut ni quitter sa librairie ni être retiré. La suppression de la librairie
-- entière (cascade) reste possible : la ligne de la librairie n'est alors plus visible.
create or replace function private.keep_library_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner'
     and exists (select 1 from public.libraries l where l.id = old.library_id)
     and not exists (
       select 1 from public.library_members m
       where m.library_id = old.library_id and m.role = 'owner' and m.user_id <> old.user_id
     ) then
    raise exception 'owner_cannot_leave: le propriétaire ne peut pas quitter sa librairie' using errcode = '42501';
  end if;
  return old;
end;
$$;

revoke all on function private.keep_library_owner() from public;

create trigger library_members_keep_owner
  before delete on public.library_members
  for each row execute function private.keep_library_owner();

-- Pas de changement de rôle depuis l'appli (un membre ne devient pas propriétaire).
revoke update on public.library_members from authenticated;
drop policy if exists library_members_update on public.library_members;

-- 2. Invitation refusée -------------------------------------------------------------------------
alter table public.invitations drop constraint if exists invitations_status_check;
alter table public.invitations
  add constraint invitations_status_check check (status in ('pending', 'accepted', 'revoked', 'declined'));

-- Validité d'une invitation : 14 jours (comme accept_invitation depuis l'étape 2).
create or replace function private.invitation_expired(p_created timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_created < now() - interval '14 days';
$$;
revoke all on function private.invitation_expired(timestamptz) from public;
grant execute on function private.invitation_expired(timestamptz) to authenticated;

-- Nom affichable d'un compte : son nom, sinon le début de son e-mail.
create or replace function private.display_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(trim(u.name), ''), split_part(u.email, '@', 1))
  from neon_auth."user" u
  where u.id = p_user;
$$;
revoke all on function private.display_name(uuid) from public;

-- Propriétaire (le plus ancien) d'une librairie.
create or replace function private.library_owner(p_library uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.user_id from public.library_members m
  where m.library_id = p_library and m.role = 'owner'
  order by m.created_at
  limit 1;
$$;
revoke all on function private.library_owner(uuid) from public;

-- 3. Fonctions de l'appli -----------------------------------------------------------------------

-- Mes librairies : la mienne (personnelle = la plus ancienne que j'ai créée) et celles où je suis membre.
create or replace function public.my_libraries()
returns table (id uuid, name text, role text, is_personal boolean, owner_name text, member_count integer)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as uid),
  personal as (
    select l.id from public.libraries l, me
    where l.created_by = me.uid
    order by l.created_at
    limit 1
  )
  select l.id, l.name, m.role,
         l.id = (select p.id from personal p) as is_personal,
         private.display_name(private.library_owner(l.id)) as owner_name,
         (select count(*)::integer from public.library_members x where x.library_id = l.id) as member_count
  from public.library_members m
  join public.libraries l on l.id = m.library_id
  join me on m.user_id = me.uid
  order by (l.id = (select p.id from personal p)) desc, l.created_at;
$$;
revoke all on function public.my_libraries() from public, anonymous;
grant execute on function public.my_libraries() to authenticated;

-- Membres d'une de mes librairies (nom, e-mail, rôle). Refus si je n'en suis pas membre.
create or replace function public.library_members_list(p_library_id uuid)
returns table (user_id uuid, name text, email text, role text, is_me boolean, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_library_id is null or p_library_id not in (select private.my_library_ids()) then
    raise exception 'forbidden: librairie introuvable ou non partagée avec ce compte' using errcode = '42501';
  end if;
  return query
    select m.user_id, private.display_name(m.user_id), lower(u.email), m.role,
           m.user_id = private.current_user_id(), m.created_at
    from public.library_members m
    join neon_auth."user" u on u.id = m.user_id
    where m.library_id = p_library_id
    order by (m.role = 'owner') desc, m.created_at;
end;
$$;
revoke all on function public.library_members_list(uuid) from public, anonymous;
grant execute on function public.library_members_list(uuid) to authenticated;

-- Inviter une adresse e-mail (propriétaire seulement). Renvoie le jeton du lien à partager.
-- Une invitation encore valide pour la même adresse est réutilisée ; une invitation expirée est remplacée.
create or replace function public.create_invitation(p_library_id uuid, p_email text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_inv   public.invitations;
begin
  if p_library_id is null or p_library_id not in (select private.my_owned_library_ids()) then
    raise exception 'forbidden: seul le propriétaire invite' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'bad_email: adresse e-mail invalide' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.library_members m join neon_auth."user" u on u.id = m.user_id
    where m.library_id = p_library_id and lower(u.email) = v_email
  ) then
    raise exception 'already_member: cette personne fait déjà partie de la librairie' using errcode = '23505';
  end if;

  select * into v_inv from public.invitations
  where library_id = p_library_id and email = v_email and status = 'pending'
  for update;
  if found and not private.invitation_expired(v_inv.created_at) then
    return v_inv.token;
  end if;
  if found then
    update public.invitations set status = 'revoked' where id = v_inv.id;
  end if;

  insert into public.invitations (library_id, email) values (p_library_id, v_email)
  returning * into v_inv;
  return v_inv.token;
end;
$$;
revoke all on function public.create_invitation(uuid, text) from public, anonymous;
grant execute on function public.create_invitation(uuid, text) to authenticated;

-- Ce que montre un lien d'invitation à la personne connectée.
-- state : pending | accepted | revoked | declined | expired | member (déjà membre).
-- email_matches : l'invitation vise l'adresse confirmée de ce compte.
create or replace function public.invitation_info(p_token uuid)
returns table (library_id uuid, library_name text, owner_name text, email text, state text, email_matches boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  if private.current_user_id() is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  select * into v_inv from public.invitations i where i.token = p_token;
  if not found then
    return;
  end if;
  return query
    select l.id, l.name, private.display_name(private.library_owner(l.id)), v_inv.email,
           case
             when l.id in (select private.my_library_ids()) then 'member'
             when v_inv.status <> 'pending' then v_inv.status
             when private.invitation_expired(v_inv.created_at) then 'expired'
             else 'pending'
           end,
           v_inv.email = private.current_user_email()
    from public.libraries l
    where l.id = v_inv.library_id;
end;
$$;
revoke all on function public.invitation_info(uuid) from public, anonymous;
grant execute on function public.invitation_info(uuid) to authenticated;

-- Invitations en attente pour mon adresse confirmée (affichées sur l'accueil, même sans le lien).
create or replace function public.my_invitations()
returns table (token uuid, library_id uuid, library_name text, owner_name text, created_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select i.token, l.id, l.name, private.display_name(private.library_owner(l.id)), i.created_at
  from public.invitations i
  join public.libraries l on l.id = i.library_id
  where i.status = 'pending'
    and i.email = private.current_user_email()
    and not private.invitation_expired(i.created_at)
    and l.id not in (select private.my_library_ids())
  order by i.created_at;
$$;
revoke all on function public.my_invitations() from public, anonymous;
grant execute on function public.my_invitations() to authenticated;

-- Accepter : messages précisés (même règles qu'à l'étape 2). Renvoie l'identifiant de la librairie.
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
  if v_user is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  if v_email is null then
    raise exception 'email_not_verified: adresse e-mail non confirmée' using errcode = '42501';
  end if;

  select * into v_inv from public.invitations where token = p_token for update;
  if not found or v_inv.status <> 'pending' or private.invitation_expired(v_inv.created_at) then
    raise exception 'invitation_invalid: invitation invalide, annulée ou expirée' using errcode = '42501';
  end if;
  if v_inv.email <> v_email then
    raise exception 'invitation_wrong_email: invitation prévue pour une autre adresse' using errcode = '42501';
  end if;

  insert into public.library_members (library_id, user_id, role)
  values (v_inv.library_id, v_user, 'member')
  on conflict (library_id, user_id) do nothing;

  update public.invitations set status = 'accepted' where id = v_inv.id;
  return v_inv.library_id;
end;
$$;
revoke all on function public.accept_invitation(uuid) from public, anonymous;
grant execute on function public.accept_invitation(uuid) to authenticated;

-- Refuser une invitation reçue.
create or replace function public.decline_invitation(p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.invitations
  set status = 'declined'
  where token = p_token and status = 'pending' and email = private.current_user_email();
  if not found then
    raise exception 'invitation_invalid: invitation introuvable' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.decline_invitation(uuid) from public, anonymous;
grant execute on function public.decline_invitation(uuid) to authenticated;

-- Quitter une librairie dont je suis membre (le propriétaire ne peut pas : trigger ci-dessus).
create or replace function public.leave_library(p_library_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.library_members
  where library_id = p_library_id and user_id = private.current_user_id();
  if not found then
    raise exception 'not_found: vous ne faites pas partie de cette librairie' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.leave_library(uuid) from public, anonymous;
grant execute on function public.leave_library(uuid) to authenticated;

-- Retirer un membre (propriétaire seulement). Ses livres rangés restent dans la librairie.
create or replace function public.remove_member(p_library_id uuid, p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_library_id is null or p_library_id not in (select private.my_owned_library_ids()) then
    raise exception 'forbidden: seul le propriétaire retire un membre' using errcode = '42501';
  end if;
  delete from public.library_members where library_id = p_library_id and user_id = p_user_id;
  if not found then
    raise exception 'not_found: ce compte ne fait pas partie de la librairie' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.remove_member(uuid, uuid) from public, anonymous;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
