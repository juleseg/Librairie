-- Cacher un livre à ses amis (0.14.0, demande de Biboune du 21/12/2026).
--   1. copies.hidden_from_friends : un livre caché n'apparaît pas chez les amis, même dans un meuble visible
--      (avant, il fallait créer chaque meuble en double, un visible et un caché) ;
--   2. friend_books, my_friends (nombre de livres) et request_loan en tiennent compte.
-- Le réglage par meuble (cabinets.hidden_from_friends) reste : un meuble caché cache tous ses livres.

alter table public.copies add column if not exists hidden_from_friends boolean not null default false;
grant update (hidden_from_friends) on public.copies to authenticated;

-- Livres d'un ami, hors meubles cachés et livres cachés.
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
    order by c.created_at;
end;
$$;
revoke all on function public.friend_books(uuid) from public, anonymous;
grant execute on function public.friend_books(uuid) to authenticated;

-- « Je peux te l'emprunter ? » : refusé aussi pour un livre caché.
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

-- Liste des amis : le nombre de livres ne compte pas les livres cachés.
drop function if exists public.my_friends();
create function public.my_friends()
returns table (friendship_id uuid, user_id uuid, name text, email text, username text, state text, since timestamptz, books integer)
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
         ) end
  from rows r
  order by (r.status = 'pending' and r.requester <> r.uid) desc, 3;
$$;
revoke all on function public.my_friends() from public, anonymous;
grant execute on function public.my_friends() to authenticated;
