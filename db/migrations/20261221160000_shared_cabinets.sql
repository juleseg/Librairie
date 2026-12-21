-- Meubles partagés entre amis (0.16.0, demande de Biboune du 21/12/2026, choix de Jules le même jour).
--
-- Un meuble partagé est rangé dans un « lieu partagé » : une librairie (libraries.shared_space) dont
-- les amis concernés sont membres. On réutilise donc le partage de librairie de l'étape 8 et toutes
-- ses règles d'accès ; l'appli affiche ces meubles directement dans « Ma maison ».
--   1. libraries.shared_space, cabinets.shared_from (librairie d'où vient le meuble) ;
--   2. share_cabinet(meuble, ami) et share_room(pièce, ami) : crée le lieu partagé au besoin, y déplace
--      le meuble avec ses étagères et ses livres, ajoute l'ami et le prévient ;
--   3. unshare_cabinet(meuble) : le meuble revient dans sa librairie d'origine ; les livres ajoutés par
--      quelqu'un d'autre repartent chez cette personne, dans « À ranger » ;
--   4. un livre est à celle qui l'a ajouté (copies.added_by) ; prêter le livre d'une autre la prévient ;
--   5. les amis de chaque membre voient les meubles partagés (sauf meuble ou livre caché) ;
--   6. my_libraries() dit si une librairie est un lieu partagé et avec qui.

-- 1. Colonnes ------------------------------------------------------------------------------------------
alter table public.libraries add column if not exists shared_space boolean not null default false;
alter table public.cabinets add column if not exists shared_from uuid references public.libraries (id) on delete set null;

-- Le déplacement d'un meuble vers une autre librairie reste interdit, sauf depuis les fonctions
-- ci-dessous (réglage local à la transaction, que l'API ne peut pas poser).
create or replace function private.keep_same_library()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('librairie.moving', true), '') = 'on' then
    return new;
  end if;
  if tg_table_name = 'cabinets' and new.room_id is distinct from old.room_id then
    if private.library_of_room(new.room_id) is distinct from private.library_of_room(old.room_id) then
      raise exception 'Une armoire ne peut pas changer de librairie' using errcode = '42501';
    end if;
  elsif tg_table_name = 'shelves' and new.cabinet_id is distinct from old.cabinet_id then
    if private.library_of_cabinet(new.cabinet_id) is distinct from private.library_of_cabinet(old.cabinet_id) then
      raise exception 'Une étagère ne peut pas changer de librairie' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

-- Nouvelles notifications : meuble partagé avec moi, mon livre prêté par une autre.
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'borrow_request', 'borrow_accepted', 'borrow_declined',
                  'return_request', 'loan_new', 'loan_returned', 'announcement', 'shared_with_you', 'lent_your_book'));

-- 2. Aides ---------------------------------------------------------------------------------------------
-- Librairie personnelle d'un compte : la plus ancienne qu'il a créée (comme ensure_personal_library).
create or replace function private.personal_library(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select l.id from public.libraries l where l.created_by = p_user order by l.created_at limit 1;
$$;
revoke all on function private.personal_library(uuid) from public;

-- Librairies d'un compte que ses amis peuvent voir : les siennes et ses lieux partagés.
create or replace function private.visible_library_ids(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.library_id from public.library_members m join public.libraries l on l.id = m.library_id
  where m.user_id = p_user and (m.role = 'owner' or l.shared_space);
$$;
revoke all on function private.visible_library_ids(uuid) from public;

-- Pièce du même nom dans une librairie (créée au besoin).
create or replace function private.room_named(p_library uuid, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room uuid;
begin
  select r.id into v_room from public.rooms r where r.library_id = p_library and r.name = p_name order by r.sort_order limit 1;
  if v_room is null then
    insert into public.rooms (library_id, name) values (p_library, p_name) returning id into v_room;
  end if;
  return v_room;
end;
$$;
revoke all on function private.room_named(uuid, text) from public;

-- Déplace un meuble (étagères et livres rangés dessus) vers une autre librairie.
create or replace function private.move_cabinet(p_cabinet uuid, p_library uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_room_name text;
begin
  select r.name into v_room_name from public.cabinets k join public.rooms r on r.id = k.room_id where k.id = p_cabinet;
  perform set_config('librairie.moving', 'on', true);
  update public.cabinets set room_id = private.room_named(p_library, v_room_name),
         sort_order = coalesce((select max(k2.sort_order) from public.cabinets k2 join public.rooms r2 on r2.id = k2.room_id
                                where r2.library_id = p_library and r2.name = v_room_name), 0) + 1
  where id = p_cabinet;
  update public.copies set library_id = p_library
  where shelf_id in (select s.id from public.shelves s where s.cabinet_id = p_cabinet) and library_id <> p_library;
  perform set_config('librairie.moving', '', true);
end;
$$;
revoke all on function private.move_cabinet(uuid, uuid) from public;

-- 3. Partager ------------------------------------------------------------------------------------------
-- Partager un de mes meubles avec un ami. Renvoie le lieu partagé.
-- Meuble déjà partagé : l'ami rejoint ce lieu (on peut être plus de deux).
create or replace function public.share_cabinet(p_cabinet_id uuid, p_friend uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := private.current_user_id();
  v_lib   uuid := private.library_of_cabinet(p_cabinet_id);
  v_space uuid;
  v_name  text;
begin
  if v_lib is null or v_lib not in (select private.my_library_ids()) then
    raise exception 'not_found: meuble introuvable' using errcode = 'P0002';
  end if;
  if p_friend is null or p_friend = v_me or not private.are_friends(v_me, p_friend) then
    raise exception 'not_friend: cette personne n''est pas dans tes amis' using errcode = '42501';
  end if;
  select name into v_name from public.cabinets where id = p_cabinet_id;

  if (select shared_space from public.libraries where id = v_lib) then
    v_space := v_lib;
  else
    if v_lib not in (select private.my_owned_library_ids()) then
      raise exception 'forbidden: seul le propriétaire partage un meuble' using errcode = '42501';
    end if;
    -- Lieu partagé existant avec cet ami (le plus petit), sinon on le crée.
    select l.id into v_space from public.libraries l
    where l.shared_space
      and exists (select 1 from public.library_members m where m.library_id = l.id and m.user_id = v_me)
      and exists (select 1 from public.library_members m where m.library_id = l.id and m.user_id = p_friend)
    order by (select count(*) from public.library_members m where m.library_id = l.id), l.created_at
    limit 1;
    if v_space is null then
      insert into public.libraries (name, created_by, shared_space)
      values (left(private.display_name(v_me) || ' & ' || private.display_name(p_friend), 100), v_me, true)
      returning id into v_space;
    end if;
    update public.cabinets set shared_from = v_lib where id = p_cabinet_id;
    perform private.move_cabinet(p_cabinet_id, v_space);
  end if;

  if not exists (select 1 from public.library_members where library_id = v_space and user_id = p_friend) then
    insert into public.library_members (library_id, user_id, role) values (v_space, p_friend, 'member');
  end if;
  perform private.notify(p_friend, 'shared_with_you', v_me, null, v_space, v_name);
  return v_space;
end;
$$;
revoke all on function public.share_cabinet(uuid, uuid) from public, anonymous;
grant execute on function public.share_cabinet(uuid, uuid) to authenticated;

-- Partager tous les meubles d'une pièce (une seule notification).
create or replace function public.share_room(p_room_id uuid, p_friend uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space uuid;
  v_k     uuid;
  v_name  text;
  v_n     integer := 0;
begin
  if private.library_of_room(p_room_id) is null or private.library_of_room(p_room_id) not in (select private.my_library_ids()) then
    raise exception 'not_found: pièce introuvable' using errcode = 'P0002';
  end if;
  select name into v_name from public.rooms where id = p_room_id;
  for v_k in select id from public.cabinets where room_id = p_room_id order by sort_order loop
    v_space := public.share_cabinet(v_k, p_friend);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then
    raise exception 'empty_room: cette pièce n''a pas de meuble' using errcode = '23514';
  end if;
  delete from public.notifications where user_id = p_friend and kind = 'shared_with_you' and ref_id = v_space
    and created_at > now() - interval '1 minute';
  perform private.notify(p_friend, 'shared_with_you', private.current_user_id(), null, v_space, v_name);
  return v_space;
end;
$$;
revoke all on function public.share_room(uuid, uuid) from public, anonymous;
grant execute on function public.share_room(uuid, uuid) to authenticated;

-- Arrêter de partager un meuble : il revient dans sa librairie d'origine (sinon chez moi).
-- Les livres ajoutés par une autre personne repartent chez elle, dans « À ranger ».
-- Un lieu partagé qui n'a plus de meuble disparaît.
create or replace function public.unshare_cabinet(p_cabinet_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid := private.current_user_id();
  v_space  uuid := private.library_of_cabinet(p_cabinet_id);
  v_target uuid;
  v_home   uuid;
begin
  if v_space is null or v_space not in (select private.my_library_ids())
     or not (select shared_space from public.libraries where id = v_space) then
    raise exception 'not_found: meuble partagé introuvable' using errcode = 'P0002';
  end if;
  select k.shared_from into v_target from public.cabinets k
  join public.libraries l on l.id = k.shared_from where k.id = p_cabinet_id;
  v_target := coalesce(v_target, private.personal_library(v_me));
  v_home := private.library_owner(v_target);

  -- Livres des autres membres : chez eux, sans emplacement.
  update public.copies c set library_id = coalesce(private.personal_library(c.added_by), v_target),
         shelf_id = null, position = null
  where c.shelf_id in (select s.id from public.shelves s where s.cabinet_id = p_cabinet_id)
    and c.added_by is not null and c.added_by is distinct from v_home
    and private.personal_library(c.added_by) is not null;

  perform private.move_cabinet(p_cabinet_id, v_target);
  update public.cabinets set shared_from = null where id = p_cabinet_id;

  if not exists (select 1 from public.cabinets k join public.rooms r on r.id = k.room_id where r.library_id = v_space) then
    update public.copies c set library_id = coalesce(private.personal_library(c.added_by), v_target), shelf_id = null, position = null
    where c.library_id = v_space;
    delete from public.libraries where id = v_space;
  end if;
  return v_target;
end;
$$;
revoke all on function public.unshare_cabinet(uuid) from public, anonymous;
grant execute on function public.unshare_cabinet(uuid) to authenticated;

-- 4. Prêter le livre d'une autre : elle est prévenue -----------------------------------------------------
create or replace function public.lend_copy(p_copy_id uuid, p_friend uuid default null, p_name text default null, p_date date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_copy public.copies;
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_id   uuid;
begin
  select * into v_copy from public.copies where id = p_copy_id;
  if not found or v_copy.library_id not in (select private.my_library_ids()) then
    raise exception 'not_found: livre introuvable' using errcode = 'P0002';
  end if;
  if p_friend is not null then
    if not private.are_friends(v_me, p_friend) then
      raise exception 'not_friend: cette personne n''est pas dans tes amis' using errcode = '42501';
    end if;
    v_name := private.display_name(p_friend);
  end if;
  if v_name is null then
    raise exception 'bad_name: indique à qui tu prêtes le livre' using errcode = '23514';
  end if;
  if p_date is not null and (p_date > current_date + 1 or p_date < date '2000-01-01') then
    raise exception 'bad_date: date de prêt invalide' using errcode = '23514';
  end if;
  if exists (select 1 from public.loans where copy_id = p_copy_id and returned_at is null) then
    raise exception 'already_lent: ce livre est déjà prêté' using errcode = '23505';
  end if;
  insert into public.loans (copy_id, lender, borrower, borrower_name, lent_on)
  values (p_copy_id, v_me, p_friend, left(v_name, 100), coalesce(p_date, current_date))
  returning id into v_id;
  perform private.notify(p_friend, 'loan_new', v_me, v_copy.book_id, v_id);
  if v_copy.added_by is not null and v_copy.added_by <> v_me and v_copy.added_by is distinct from p_friend
     and exists (select 1 from public.library_members m where m.library_id = v_copy.library_id and m.user_id = v_copy.added_by) then
    perform private.notify(v_copy.added_by, 'lent_your_book', v_me, v_copy.book_id, v_id, left(v_name, 100));
  end if;
  return v_id;
end;
$$;
revoke all on function public.lend_copy(uuid, uuid, text, date) from public, anonymous;
grant execute on function public.lend_copy(uuid, uuid, text, date) to authenticated;

-- 5. Ce que voient les amis : leurs librairies et leurs lieux partagés -------------------------------------
create or replace function public.friend_shelves(p_friend uuid)
returns table (library_id uuid, library_name text, room_id uuid, room_name text, room_order integer,
               cabinet_id uuid, cabinet_name text, cabinet_order integer, shelf_id uuid, shelf_number integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.are_friends(private.current_user_id(), p_friend) then
    raise exception 'not_friend: cette personne n''est pas dans tes amis' using errcode = '42501';
  end if;
  return query
    select l.id, l.name, r.id, r.name, r.sort_order, k.id, k.name, k.sort_order, s.id, s.sort_order
    from public.libraries l
    join public.rooms r on r.library_id = l.id
    join public.cabinets k on k.room_id = r.id and not k.hidden_from_friends
    join public.shelves s on s.cabinet_id = k.id
    where l.id in (select private.visible_library_ids(p_friend))
      and private.shares_books(p_friend)
    order by l.shared_space, l.created_at, r.sort_order, k.sort_order, s.sort_order;
end;
$$;
revoke all on function public.friend_shelves(uuid) from public, anonymous;
grant execute on function public.friend_shelves(uuid) to authenticated;

create or replace function public.friend_books(p_friend uuid)
returns table (copy_id uuid, library_id uuid, shelf_id uuid, "position" integer, created_at timestamptz,
               book_id uuid, isbn text, title text, authors text[], cover_url text, pages integer, source text,
               lent boolean, asked boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  if not private.are_friends(v_me, p_friend) then
    raise exception 'not_friend: cette personne n''est pas dans tes amis' using errcode = '42501';
  end if;
  return query
    select c.id, c.library_id, c.shelf_id, c.position, c.created_at,
           b.id, b.isbn, b.title, b.authors, b.cover_url, b.pages, b.source,
           exists (select 1 from public.loans x where x.copy_id = c.id and x.returned_at is null),
           exists (select 1 from public.loan_requests q where q.copy_id = c.id and q.requester = v_me and q.status = 'pending')
    from public.copies c
    join public.books b on b.id = c.book_id
    left join public.shelves s on s.id = c.shelf_id
    left join public.cabinets k on k.id = s.cabinet_id
    where c.library_id in (select private.visible_library_ids(p_friend))
      and not c.hidden_from_friends
      and not coalesce(k.hidden_from_friends, false)
      and private.shares_books(p_friend)
    order by c.created_at;
end;
$$;
revoke all on function public.friend_books(uuid) from public, anonymous;
grant execute on function public.friend_books(uuid) to authenticated;

-- Demande d'emprunt : elle va à la propriétaire du livre (celle qui l'a ajouté) si on est amis,
-- sinon à un membre du lieu partagé qui est mon ami (il peut le prêter ; la propriétaire est prévenue).
create or replace function public.request_loan(p_copy_id uuid, p_message text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := private.current_user_id();
  v_copy  public.copies;
  v_owner uuid;
  v_id    uuid;
begin
  select * into v_copy from public.copies where id = p_copy_id;
  if found and not v_copy.hidden_from_friends
     and not exists (select 1 from public.shelves s join public.cabinets k on k.id = s.cabinet_id
                     where s.id = v_copy.shelf_id and k.hidden_from_friends) then
    select m.user_id into v_owner from public.library_members m
    where m.library_id = v_copy.library_id and m.user_id <> v_me
      and private.are_friends(v_me, m.user_id)
      and v_copy.library_id in (select private.visible_library_ids(m.user_id))
      and private.shares_books(m.user_id)
    order by private.accepts_requests(m.user_id) desc, (m.user_id = v_copy.added_by) desc, (m.role = 'owner') desc, m.created_at
    limit 1;
  end if;
  if v_owner is null then
    raise exception 'not_found: livre introuvable' using errcode = 'P0002';
  end if;
  if not private.accepts_requests(v_owner) then
    raise exception 'requests_off: cet ami ne prend pas de demandes' using errcode = '42501';
  end if;
  if exists (select 1 from public.loan_requests where copy_id = p_copy_id and requester = v_me and status = 'pending') then
    raise exception 'already_asked: demande déjà envoyée' using errcode = '23505';
  end if;
  insert into public.loan_requests (copy_id, requester, owner, message)
  values (p_copy_id, v_me, v_owner, nullif(left(trim(p_message), 500), ''))
  returning id into v_id;
  perform private.notify(v_owner, 'borrow_request', v_me, v_copy.book_id, v_id, p_message);
  return v_id;
end;
$$;
revoke all on function public.request_loan(uuid, text) from public, anonymous;
grant execute on function public.request_loan(uuid, text) to authenticated;

-- Liste des amis : le nombre de livres compte aussi leurs lieux partagés.
drop function if exists public.my_friends();
create function public.my_friends()
returns table (friendship_id uuid, user_id uuid, name text, email text, username text, state text, since timestamptz, books integer,
               asks_ok boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as uid, private.current_user_email() as mail),
  rows as (
    select f.*, case when f.requester = me.uid then f.addressee else f.requester end as other, me.uid, me.mail
    from public.friendships f, me
    where f.requester = me.uid
       or f.addressee = me.uid
       or (f.addressee is null and f.status = 'pending' and f.addressee_email = me.mail)
  )
  select r.id,
         r.other,
         coalesce(private.display_name(r.other), split_part(r.addressee_email, '@', 1)),
         case when r.requester = r.uid then r.addressee_email end,
         (select p.username from public.profiles p where p.user_id = r.other),
         case when r.status = 'accepted' then 'friend' when r.requester = r.uid then 'outgoing' else 'incoming' end,
         coalesce(r.accepted_at, r.created_at),
         case when r.status = 'accepted' then (
           select count(*)::integer from public.copies c
           left join public.shelves s on s.id = c.shelf_id
           left join public.cabinets k on k.id = s.cabinet_id
           where c.library_id in (select private.visible_library_ids(r.other))
             and not c.hidden_from_friends and not coalesce(k.hidden_from_friends, false)
             and private.shares_books(r.other)
         ) end,
         r.status = 'accepted' and private.shares_books(r.other) and private.accepts_requests(r.other)
  from rows r
  order by (r.status = 'pending' and r.requester <> r.uid) desc, 3;
$$;
revoke all on function public.my_friends() from public, anonymous;
grant execute on function public.my_friends() to authenticated;

-- 6. Mes librairies : lieu partagé ou non, et avec qui ------------------------------------------------------
drop function if exists public.my_libraries();
create function public.my_libraries()
returns table (id uuid, name text, role text, is_personal boolean, owner_name text, member_count integer,
               shared_space boolean, shared_with text)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as uid),
  personal as (select private.personal_library((select uid from me)) as id)
  select l.id, l.name, m.role,
         l.id = (select p.id from personal p) as is_personal,
         private.display_name(private.library_owner(l.id)) as owner_name,
         (select count(*)::integer from public.library_members x where x.library_id = l.id) as member_count,
         l.shared_space,
         (select string_agg(private.display_name(x.user_id), ', ' order by x.created_at)
            from public.library_members x where x.library_id = l.id and x.user_id <> me.uid) as shared_with
  from public.library_members m
  join public.libraries l on l.id = m.library_id
  join me on m.user_id = me.uid
  order by (l.id = (select p.id from personal p)) desc, l.shared_space, l.created_at;
$$;
revoke all on function public.my_libraries() from public, anonymous;
grant execute on function public.my_libraries() to authenticated;
