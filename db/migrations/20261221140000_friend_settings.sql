-- 15. Réglages des amis (0.15.0)
-- Deux réglages simples, rangés dans public.profiles (vrais par défaut) :
--   share_books    : mes amis voient mes livres (faux = toute ma bibliothèque leur est cachée) ;
--   allow_requests : mes amis peuvent me demander un livre.
-- friend_shelves, friend_books, request_loan et my_friends en tiennent compte (my_friends gagne asks_ok).

alter table public.profiles add column if not exists share_books boolean not null default true;
alter table public.profiles add column if not exists allow_requests boolean not null default true;

create or replace function private.shares_books(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select share_books from public.profiles where user_id = p_user), true);
$$;
revoke all on function private.shares_books(uuid) from public;

create or replace function private.accepts_requests(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select allow_requests from public.profiles where user_id = p_user), true);
$$;
revoke all on function private.accepts_requests(uuid) from public;

-- Mon profil : code, pseudo et les deux réglages.
drop function if exists public.my_profile();
create function public.my_profile()
returns table (friend_code text, username text, share_books boolean, allow_requests boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.profiles;
begin
  if private.current_user_id() is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  v := private.ensure_profile(private.current_user_id());
  return query select v.friend_code, v.username, v.share_books, v.allow_requests;
end;
$$;
revoke all on function public.my_profile() from public, anonymous;
grant execute on function public.my_profile() to authenticated;

-- Changer un réglage (null = inchangé).
create or replace function public.set_friend_settings(p_share_books boolean default null, p_allow_requests boolean default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  perform private.ensure_profile(v_me);
  update public.profiles
     set share_books = coalesce(p_share_books, share_books),
         allow_requests = coalesce(p_allow_requests, allow_requests)
   where user_id = v_me;
end;
$$;
revoke all on function public.set_friend_settings(boolean, boolean) from public, anonymous;
grant execute on function public.set_friend_settings(boolean, boolean) to authenticated;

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
    where l.id in (select private.owned_library_ids(p_friend))
      and private.shares_books(p_friend)
    order by l.created_at, r.sort_order, k.sort_order, s.sort_order;
end;
$$;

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
    where c.library_id in (select private.owned_library_ids(p_friend))
      and not c.hidden_from_friends
      and not coalesce(k.hidden_from_friends, false)
      and private.shares_books(p_friend)
    order by c.created_at;
end;
$$;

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
  if found then v_owner := private.library_owner(v_copy.library_id); end if;
  if v_owner is null or not private.are_friends(v_me, v_owner) or v_copy.hidden_from_friends
     or exists (select 1 from public.shelves s join public.cabinets k on k.id = s.cabinet_id
                where s.id = v_copy.shelf_id and k.hidden_from_friends) then
    raise exception 'not_found: livre introuvable' using errcode = 'P0002';
  end if;
  if not private.shares_books(v_owner) then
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
           where c.library_id in (select private.owned_library_ids(r.other))
             and not c.hidden_from_friends and not coalesce(k.hidden_from_friends, false)
             and private.shares_books(r.other)
         ) end,
         r.status = 'accepted' and private.shares_books(r.other) and private.accepts_requests(r.other)
  from rows r
  order by (r.status = 'pending' and r.requester <> r.uid) desc, 3;
$$;
revoke all on function public.my_friends() from public, anonymous;
grant execute on function public.my_friends() to authenticated;
