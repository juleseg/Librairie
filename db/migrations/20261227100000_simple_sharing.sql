-- Partage simplifié (0.24.0, choix de Jules du 27/12/2026, D-042).
--
-- On partage soit toute sa maison, soit un meuble, avec des personnes précises. « Partager » = ranger,
-- scanner et prêter ensemble ; chacun garde ses livres (copies.added_by).
--   1. Partage exact : un meuble n'est visible que des personnes choisies pour lui. Il vit dans la maison de
--      son propriétaire, ou dans un lieu partagé (libraries.shared_space) qui a exactement ces personnes.
--      Avant, ajouter un ami à un meuble déjà partagé lui ouvrait tous les meubles du même lieu.
--   2. share_with, stop_sharing (propriétaire), leave_sharing (invité), my_sharing (qui partage quoi).
--      Quand quelqu'un part, ses livres repartent chez lui, dans « À ranger ».
--   3. Liens d'invitation : un code, une seule utilisation, 7 jours, sans adresse e-mail. Accepter crée
--      l'amitié et le partage.
--   4. Retirer un ami arrête aussi les partages avec lui.
-- Les anciennes fonctions gardent leur signature (appli encore en cache sur un téléphone).

-- 1. Aides ---------------------------------------------------------------------------------------------
-- Maison d'origine d'un meuble : là où il revient quand il n'est plus partagé à part.
create or replace function private.cabinet_home(p_cabinet uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when l.shared_space then coalesce(k.shared_from, private.personal_library(private.library_owner(l.id))) else l.id end
  from public.cabinets k
  join public.rooms r on r.id = k.room_id
  join public.libraries l on l.id = r.library_id
  where k.id = p_cabinet;
$$;
revoke all on function private.cabinet_home(uuid) from public;

-- Propriétaire d'un meuble : la seule personne qui règle son partage.
create or replace function private.cabinet_host(p_cabinet uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.library_owner(private.cabinet_home(p_cabinet));
$$;
revoke all on function private.cabinet_host(uuid) from public;

create or replace function private.member_ids(p_library uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.user_id order by m.user_id), '{}') from public.library_members m where m.library_id = p_library;
$$;
revoke all on function private.member_ids(uuid) from public;

-- Met un meuble là où exactement ces personnes le voient. Les livres des autres repartent chez elles.
create or replace function private.settle_cabinet(p_cabinet uuid, p_users uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from   uuid := private.library_of_cabinet(p_cabinet);
  v_home   uuid := private.cabinet_home(p_cabinet);
  v_host   uuid := private.library_owner(v_home);
  v_users  uuid[];
  v_target uuid;
  v_order  integer;
begin
  -- Le propriétaire et ceux qui partagent toute sa maison voient toujours le meuble.
  select array_agg(distinct u order by u) into v_users
  from unnest(p_users || private.member_ids(v_home)) u where u is not null;

  if v_users = private.member_ids(v_home) then
    v_target := v_home;
  elsif v_users = private.member_ids(v_from) then
    return v_from;
  else
    select l.id into v_target from public.libraries l
    where l.shared_space and private.library_owner(l.id) = v_host and private.member_ids(l.id) = v_users
    order by l.created_at limit 1;
    if v_target is null then
      insert into public.libraries (name, created_by, shared_space)
      values (left((select string_agg(private.display_name(u), ' & ' order by u <> v_host, private.display_name(u)) from unnest(v_users) u), 100),
              v_host, true)
      returning id into v_target;
      insert into public.library_members (library_id, user_id, role)
      select v_target, u, 'member' from unnest(v_users) u where u <> v_host
      on conflict (library_id, user_id) do nothing;
    end if;
  end if;

  update public.copies c set library_id = private.personal_library(c.added_by), shelf_id = null, position = null
  where c.shelf_id in (select s.id from public.shelves s where s.cabinet_id = p_cabinet)
    and c.added_by is not null and not c.added_by = any (v_users)
    and private.personal_library(c.added_by) is not null;

  if v_target <> v_from then
    select sort_order into v_order from public.cabinets where id = p_cabinet;
    perform private.move_cabinet(p_cabinet, v_target);
    -- Partager ne change pas la place du meuble dans « Ma maison ».
    update public.cabinets set sort_order = v_order where id = p_cabinet;
  end if;
  update public.cabinets set shared_from = case when v_target = v_home then null else v_home end where id = p_cabinet;

  -- Lieu partagé vidé : ses livres non rangés repartent chez chacun, puis il disparaît.
  if v_from <> v_target and (select shared_space from public.libraries where id = v_from) then
    if not exists (select 1 from public.cabinets k join public.rooms r on r.id = k.room_id where r.library_id = v_from) then
      update public.copies c set library_id = coalesce(private.personal_library(c.added_by), v_home), shelf_id = null, position = null
      where c.library_id = v_from;
      delete from public.libraries where id = v_from;
    else
      delete from public.rooms r where r.library_id = v_from
        and not exists (select 1 from public.cabinets k where k.room_id = r.id);
    end if;
  end if;
  return v_target;
end;
$$;
revoke all on function private.settle_cabinet(uuid, uuid[]) from public;

-- Ouvre un meuble (ou toute la maison si p_cabinet est null) à quelqu'un. Vrai si c'est nouveau.
create or replace function private.share_add(p_host uuid, p_user uuid, p_cabinet uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_home uuid;
  v_k    uuid;
begin
  if p_cabinet is not null then
    if p_user = any (private.member_ids(private.library_of_cabinet(p_cabinet))) then
      return false;
    end if;
    perform private.settle_cabinet(p_cabinet, private.member_ids(private.library_of_cabinet(p_cabinet)) || p_user);
    return true;
  end if;
  v_home := private.personal_library(p_host);
  perform 1 from public.libraries where id = v_home for update;
  if v_home is null or p_user = any (private.member_ids(v_home)) then
    return false;
  end if;
  insert into public.library_members (library_id, user_id, role) values (v_home, p_user, 'member');
  -- Ses meubles partagés à part gardent leurs personnes, plus celle-ci.
  for v_k in
    select k.id from public.cabinets k join public.rooms r on r.id = k.room_id
    where r.library_id <> v_home and private.cabinet_home(k.id) = v_home
  loop
    perform private.settle_cabinet(v_k, private.member_ids(private.library_of_cabinet(v_k)));
  end loop;
  return true;
end;
$$;
revoke all on function private.share_add(uuid, uuid, uuid) from public;

-- Referme un meuble à quelqu'un, ou (p_cabinet null) tout ce que p_host partage avec lui. Vrai s'il y avait un partage.
create or replace function private.share_remove(p_host uuid, p_user uuid, p_cabinet uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lib  uuid;
  v_k    uuid;
  v_done boolean := false;
begin
  if p_user = p_host then
    return false;
  end if;
  if p_cabinet is not null then
    if p_user = any (private.member_ids(private.cabinet_home(p_cabinet))) then
      raise exception 'whole_home: cette personne partage toute la maison' using errcode = '23514';
    end if;
    if not p_user = any (private.member_ids(private.library_of_cabinet(p_cabinet))) then
      return false;
    end if;
    perform private.settle_cabinet(p_cabinet, array_remove(private.member_ids(private.library_of_cabinet(p_cabinet)), p_user));
    return true;
  end if;
  for v_lib in
    select m.library_id from public.library_members m join public.libraries l on l.id = m.library_id
    where m.user_id = p_user and not l.shared_space and private.library_owner(l.id) = p_host
  loop
    update public.copies c set library_id = private.personal_library(p_user), shelf_id = null, position = null
    where c.library_id = v_lib and c.added_by = p_user and private.personal_library(p_user) is not null;
    delete from public.library_members where library_id = v_lib and user_id = p_user;
    v_done := true;
  end loop;
  for v_k in
    select k.id from public.cabinets k
    join public.rooms r on r.id = k.room_id
    join public.libraries l on l.id = r.library_id and l.shared_space
    join public.library_members m on m.library_id = l.id and m.user_id = p_user
    where private.cabinet_host(k.id) = p_host
  loop
    perform private.settle_cabinet(v_k, array_remove(private.member_ids(private.library_of_cabinet(v_k)), p_user));
    v_done := true;
  end loop;
  return v_done;
end;
$$;
revoke all on function private.share_remove(uuid, uuid, uuid) from public;

-- Vérifie que ce meuble est à moi (le propriétaire règle le partage, pas les invités).
create or replace function private.check_my_cabinet(p_cabinet uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if private.library_of_cabinet(p_cabinet) is null or private.library_of_cabinet(p_cabinet) not in (select private.my_library_ids()) then
    raise exception 'not_found: meuble introuvable' using errcode = 'P0002';
  end if;
  if private.cabinet_host(p_cabinet) is distinct from private.current_user_id() then
    raise exception 'not_host: seul le propriétaire du meuble règle son partage' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.check_my_cabinet(uuid) from public;

-- 2. Partager, arrêter, quitter --------------------------------------------------------------------------
-- p_cabinet null = toute la maison.
create or replace function public.share_with(p_friend uuid, p_cabinet uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  if p_cabinet is not null then
    perform private.check_my_cabinet(p_cabinet);
  end if;
  if p_friend is null or p_friend = v_me or not private.are_friends(v_me, p_friend) then
    raise exception 'not_friend: cette personne n''est pas dans tes amis' using errcode = '42501';
  end if;
  if private.share_add(v_me, p_friend, p_cabinet) then
    perform private.notify(p_friend, 'shared_with_you', v_me, null,
      coalesce(private.library_of_cabinet(p_cabinet), private.personal_library(v_me)),
      (select name from public.cabinets where id = p_cabinet));
  end if;
end;
$$;
revoke all on function public.share_with(uuid, uuid) from public, anonymous;
grant execute on function public.share_with(uuid, uuid) to authenticated;

create or replace function public.stop_sharing(p_user uuid, p_cabinet uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  if p_cabinet is not null then
    perform private.check_my_cabinet(p_cabinet);
  end if;
  if v_me is null or not private.share_remove(v_me, p_user, p_cabinet) then
    raise exception 'not_found: rien n''est partagé avec cette personne' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.stop_sharing(uuid, uuid) from public, anonymous;
grant execute on function public.stop_sharing(uuid, uuid) to authenticated;

-- Je ne veux plus ranger chez p_host : un meuble, ou tout.
create or replace function public.leave_sharing(p_host uuid, p_cabinet uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  if v_me is null or (p_cabinet is not null and private.cabinet_host(p_cabinet) is distinct from p_host)
     or not private.share_remove(p_host, v_me, p_cabinet) then
    raise exception 'not_found: rien n''est partagé avec toi' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.leave_sharing(uuid, uuid) from public, anonymous;
grant execute on function public.leave_sharing(uuid, uuid) to authenticated;

-- Qui partage quoi avec moi : une ligne par personne et par maison (cabinet_id null) ou meuble partagé à part.
create or replace function public.my_sharing()
returns table (library_id uuid, cabinet_id uuid, host uuid, host_name text, user_id uuid, name text, whole_home boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with mine as (
    select l.id, l.shared_space from public.libraries l where l.id in (select private.my_library_ids())
  )
  select l.id, null::uuid, private.library_owner(l.id), private.display_name(private.library_owner(l.id)),
         m.user_id, private.display_name(m.user_id), true
  from mine l join public.library_members m on m.library_id = l.id
  where not l.shared_space and cardinality(private.member_ids(l.id)) > 1
  union all
  select l.id, k.id, private.cabinet_host(k.id), private.display_name(private.cabinet_host(k.id)),
         m.user_id, private.display_name(m.user_id), m.user_id = any (private.member_ids(private.cabinet_home(k.id)))
  from mine l
  join public.rooms r on r.library_id = l.id
  join public.cabinets k on k.room_id = r.id
  join public.library_members m on m.library_id = l.id
  where l.shared_space;
$$;
revoke all on function public.my_sharing() from public, anonymous;
grant execute on function public.my_sharing() to authenticated;

-- 3. Anciennes fonctions, avec les nouvelles règles --------------------------------------------------------
create or replace function public.share_cabinet(p_cabinet_id uuid, p_friend uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.share_with(p_friend, p_cabinet_id);
  return private.library_of_cabinet(p_cabinet_id);
end;
$$;

-- Arrêter tout partage à part d'un meuble : par son propriétaire, ou (ancienne appli) par un invité.
create or replace function public.unshare_cabinet(p_cabinet_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid := private.library_of_cabinet(p_cabinet_id);
begin
  if v_space is null or v_space not in (select private.my_library_ids())
     or not (select shared_space from public.libraries where id = v_space) then
    raise exception 'not_found: meuble partagé introuvable' using errcode = 'P0002';
  end if;
  return private.settle_cabinet(p_cabinet_id, '{}');
end;
$$;

-- 4. Retirer un ami : les partages avec lui s'arrêtent, dans les deux sens -----------------------------------
create or replace function public.remove_friend(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := private.current_user_id();
  v_f     public.friendships;
  v_other uuid;
begin
  delete from public.friendships
  where id = p_friendship_id and (requester = v_me or addressee = v_me)
  returning * into v_f;
  if not found then
    raise exception 'not_found: ami introuvable' using errcode = 'P0002';
  end if;
  v_other := case when v_f.requester = v_me then v_f.addressee else v_f.requester end;
  if v_f.status = 'accepted' and v_other is not null then
    perform private.share_remove(v_me, v_other, null);
    perform private.share_remove(v_other, v_me, null);
  end if;
end;
$$;

-- 5. Liens d'invitation ----------------------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'borrow_request', 'borrow_accepted', 'borrow_declined',
                  'return_request', 'loan_new', 'loan_returned', 'announcement', 'shared_with_you', 'lent_your_book',
                  'book_found', 'link_accepted'));

create table public.share_links (
  code       text primary key,
  created_by uuid not null references neon_auth."user" (id) on delete cascade,
  scope      text not null check (scope in ('friend', 'home', 'cabinet')),
  cabinet_id uuid references public.cabinets (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_by    uuid references neon_auth."user" (id) on delete set null,
  used_at    timestamptz,
  check ((scope = 'cabinet') = (cabinet_id is not null))
);
create index share_links_created_by_idx on public.share_links (created_by, created_at);
create index share_links_cabinet_idx on public.share_links (cabinet_id) where cabinet_id is not null;
create index share_links_used_by_idx on public.share_links (used_by) where used_by is not null;
-- Aucun accès direct : tout passe par les fonctions ci-dessous.
alter table public.share_links enable row level security;
revoke all on public.share_links from public, anonymous, authenticated;

-- 10 caractères tirés au sort parmi 32 (50 bits), sans 0, O, 1 ni I.
create or replace function private.new_link_code()
returns text
language sql
volatile
set search_path = ''
as $$
  with b as (select decode(replace(gen_random_uuid()::text, '-', ''), 'hex') as x)
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b.x, i) & 31) + 1, 1), '')
  from b, unnest(array[0, 1, 2, 3, 4, 5, 10, 11, 12, 13]) i;
$$;
revoke all on function private.new_link_code() from public;

create or replace function public.create_share_link(p_scope text, p_cabinet uuid default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_code text;
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  if p_scope is null or p_scope not in ('friend', 'home', 'cabinet') or (p_scope = 'cabinet') <> (p_cabinet is not null) then
    raise exception 'bad_input: lien invalide' using errcode = '23514';
  end if;
  if p_cabinet is not null then
    perform private.check_my_cabinet(p_cabinet);
  end if;
  delete from public.share_links where created_by = v_me and created_at < now() - interval '30 days';
  if (select count(*) from public.share_links where created_by = v_me and created_at > now() - interval '1 day') >= 50 then
    raise exception 'too_many: trop de liens aujourd''hui' using errcode = '54000';
  end if;
  insert into public.share_links (code, created_by, scope, cabinet_id)
  values (private.new_link_code(), v_me, p_scope, p_cabinet) returning code into v_code;
  return v_code;
end;
$$;
revoke all on function public.create_share_link(text, uuid) from public, anonymous;
grant execute on function public.create_share_link(text, uuid) to authenticated;

-- Ce que montre un lien, même avant la connexion : qui invite, à quoi, et s'il marche encore.
-- state : pending | used | expired | own (mon lien) | done (déjà accepté par moi). Aucune ligne = lien inconnu.
create or replace function public.share_link_info(p_code text)
returns table (scope text, host_name text, cabinet_name text, state text, books integer, covers jsonb)
language sql
stable
security definer
set search_path = ''
as $$
  with k as (
    select s.*, private.personal_library(s.created_by) as home,
           case
             when s.used_by is not null and s.used_by = private.current_user_id() then 'done'
             when s.used_at is not null then 'used'
             when s.created_at < now() - interval '7 days' then 'expired'
             when s.created_by = private.current_user_id() then 'own'
             else 'pending'
           end as st
    from public.share_links s where s.code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g'))
  ),
  -- Rien du contenu n'est montré par un lien qui ne marche plus.
  c as (
    select b.title, b.cover_url, x.created_at
    from k
    join public.copies x on not x.hidden_from_friends and k.st in ('pending', 'own') and k.scope <> 'friend'
     and ((k.scope = 'home' and x.library_id = k.home)
       or (k.scope = 'cabinet' and x.shelf_id in (select h.id from public.shelves h where h.cabinet_id = k.cabinet_id)))
    join public.books b on b.id = x.book_id
  )
  select k.scope, private.display_name(k.created_by), (select name from public.cabinets where id = k.cabinet_id), k.st,
         (select count(*)::integer from c),
         (select coalesce(jsonb_agg(jsonb_build_object('title', y.title, 'cover_url', y.cover_url)), '[]'::jsonb)
            from (select c.title, c.cover_url from c order by (c.cover_url is null), c.created_at limit 6) y)
  from k;
$$;
revoke all on function public.share_link_info(text) from public;
grant execute on function public.share_link_info(text) to anonymous, authenticated;

-- Deviennent amis tout de suite (une demande en attente entre eux est acceptée).
create or replace function private.befriend(p_a uuid, p_b uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
begin
  if private.are_friends(p_a, p_b) then
    return;
  end if;
  select array_agg(f.id order by f.addressee is null, f.created_at) into v_ids
  from public.friendships f
  where f.status = 'pending' and (
    (f.requester = p_a and (f.addressee = p_b or (f.addressee is null and f.addressee_email =
      (select lower(u.email) from neon_auth."user" u where u.id = p_b and u."emailVerified"))))
    or (f.requester = p_b and (f.addressee = p_a or (f.addressee is null and f.addressee_email =
      (select lower(u.email) from neon_auth."user" u where u.id = p_a and u."emailVerified")))));
  if v_ids is null then
    insert into public.friendships (requester, addressee, status, accepted_at) values (p_a, p_b, 'accepted', now());
  else
    delete from public.friendships where id = any (v_ids[2:]);
    update public.friendships f set status = 'accepted', accepted_at = now(),
           addressee = case when f.requester = p_a then p_b else p_a end
    where f.id = v_ids[1];
    delete from public.notifications where kind = 'friend_request' and ref_id = any (v_ids);
  end if;
end;
$$;
revoke all on function private.befriend(uuid, uuid) from public;

-- Accepter un lien : amis, partage actif, lien consommé. Renvoie le meuble partagé (null pour une maison ou un ami).
create or replace function public.accept_share_link(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
  v_l  public.share_links;
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  if private.current_user_email() is null then
    raise exception 'email_not_verified: adresse e-mail non confirmée' using errcode = '42501';
  end if;
  select * into v_l from public.share_links where code = upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')) for update;
  if found and v_l.used_by = v_me then
    return v_l.cabinet_id;   -- deuxième appui : déjà fait
  end if;
  if v_l.code is null or v_l.used_at is not null or v_l.created_at < now() - interval '7 days'
     or (v_l.scope = 'cabinet' and private.cabinet_host(v_l.cabinet_id) is distinct from v_l.created_by) then
    raise exception 'link_invalid: lien déjà utilisé ou expiré' using errcode = '42501';
  end if;
  if v_l.created_by = v_me then
    raise exception 'own_link: c''est ton propre lien' using errcode = '23514';
  end if;
  perform private.befriend(v_l.created_by, v_me);
  if v_l.scope <> 'friend' then
    perform private.share_add(v_l.created_by, v_me, v_l.cabinet_id);
  end if;
  update public.share_links set used_by = v_me, used_at = now() where code = v_l.code;
  perform private.notify(v_l.created_by, 'link_accepted', v_me, null, null, (select name from public.cabinets where id = v_l.cabinet_id));
  return v_l.cabinet_id;
end;
$$;
revoke all on function public.accept_share_link(text) from public, anonymous;
grant execute on function public.accept_share_link(text) to authenticated;
