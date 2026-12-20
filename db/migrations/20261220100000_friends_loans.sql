-- 11. Amis, bibliothèques des amis, prêts, demandes et notifications (0.11.0)
-- Demande de Jules (20/12/2026) : rester très simple.
--   1. public.friendships     : demande d'ami (par e-mail, même sans compte), acceptée ou non ;
--   2. cabinets.hidden_from_friends : un meuble caché n'apparaît pas chez les amis ;
--   3. public.loans           : prêt d'un exemplaire (à un ami ou à une personne sans compte).
--      L'exemplaire garde son étagère et sa place : prêté, il est seulement masqué des étagères ;
--      au retour, il réapparaît là où il était ;
--   4. public.loan_requests   : « Je peux te l'emprunter ? » (ami → propriétaire) ;
--   5. public.notifications   : petites notifications dans l'appli (aucun e-mail) ;
--   6. public.reads           : « Lu » (case discrète, par compte, privée) ;
--   7. administration : comptes et chiffres, annonce à tous.
-- Aucune table n'est accessible directement : tout passe par les fonctions ci-dessous
-- (POST <API>/rpc/<nom>), qui vérifient les droits. Erreurs à préfixe stable (« not_friend: … »).

-- 0. Outils -----------------------------------------------------------------------------------------

-- Bibliothèques (librairies) dont ce compte est propriétaire : ce que voient ses amis.
create or replace function private.owned_library_ids(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.library_id from public.library_members m where m.user_id = p_user and m.role = 'owner';
$$;
revoke all on function private.owned_library_ids(uuid) from public;

-- 2. Meubles cachés aux amis (avant les fonctions qui lisent la colonne) ---------------------------
alter table public.cabinets add column if not exists hidden_from_friends boolean not null default false;
grant update (hidden_from_friends) on public.cabinets to authenticated;

-- 1. Amis -------------------------------------------------------------------------------------------
-- Une ligne par demande. addressee est rempli quand le compte existe (ou à l'acceptation) ;
-- addressee_email permet d'inviter quelqu'un qui n'a pas encore de compte : la demande l'attend.
create table if not exists public.friendships (
  id              uuid primary key default gen_random_uuid(),
  requester       uuid not null references neon_auth."user" (id) on delete cascade,
  addressee       uuid references neon_auth."user" (id) on delete cascade,
  addressee_email text not null check (char_length(addressee_email) <= 254),
  status          text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at      timestamptz not null default now(),
  accepted_at     timestamptz
);
create index if not exists friendships_requester_idx on public.friendships (requester);
create index if not exists friendships_addressee_idx on public.friendships (addressee);
create index if not exists friendships_email_idx on public.friendships (addressee_email) where addressee is null;
create unique index if not exists friendships_pair_email_uniq on public.friendships (requester, addressee_email);
alter table public.friendships enable row level security;
revoke all on public.friendships from public, anonymous, authenticated;

-- Mes amis (demandes acceptées), dans les deux sens.
create or replace function private.friend_ids(p_user uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when f.requester = p_user then f.addressee else f.requester end
  from public.friendships f
  where f.status = 'accepted' and f.addressee is not null and (f.requester = p_user or f.addressee = p_user);
$$;
revoke all on function private.friend_ids(uuid) from public;

create or replace function private.are_friends(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_a is not null and p_b is not null and exists (select 1 from private.friend_ids(p_a) x where x = p_b);
$$;
revoke all on function private.are_friends(uuid, uuid) from public;

-- 5. Notifications (avant les fonctions qui en créent) ---------------------------------------------
-- kind : friend_request, friend_accepted, borrow_request, borrow_accepted, borrow_declined,
--        return_request, loan_new (on t'a prêté un livre), loan_returned, announcement.
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references neon_auth."user" (id) on delete cascade,
  kind        text not null check (kind in ('friend_request', 'friend_accepted', 'borrow_request', 'borrow_accepted',
                                            'borrow_declined', 'return_request', 'loan_new', 'loan_returned', 'announcement')),
  actor       uuid references neon_auth."user" (id) on delete set null,
  book_id     uuid references public.books (id) on delete set null,
  ref_id      uuid,                                    -- demande, prêt ou demande d'ami concerné
  message     text check (char_length(message) <= 500),
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from public, anonymous, authenticated;

create or replace function private.notify(p_user uuid, p_kind text, p_actor uuid, p_book uuid, p_ref uuid, p_message text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, kind, actor, book_id, ref_id, message)
  select p_user, p_kind, p_actor, p_book, p_ref, nullif(left(trim(p_message), 500), '')
  where p_user is not null;
$$;
revoke all on function private.notify(uuid, text, uuid, uuid, uuid, text) from public;

-- Demander quelqu'un en ami par son e-mail. Réponse identique que le compte existe ou non
-- (on ne révèle pas qui a un compte). S'il m'avait déjà demandé, la demande est acceptée.
create or replace function public.add_friend(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := private.current_user_id();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_other uuid;
  v_f     public.friendships;
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
    raise exception 'bad_email: adresse e-mail invalide' using errcode = '23514';
  end if;
  if v_email = (select lower(u.email) from neon_auth."user" u where u.id = v_me) then
    raise exception 'self_friend: c''est ton adresse' using errcode = '23514';
  end if;
  select u.id into v_other from neon_auth."user" u where lower(u.email) = v_email and u."emailVerified";

  if v_other is not null then
    if private.are_friends(v_me, v_other) then
      return 'already';
    end if;
    -- Il ou elle m'avait déjà demandé : on accepte.
    select * into v_f from public.friendships
    where requester = v_other and status = 'pending'
      and (addressee = v_me or (addressee is null and addressee_email = private.current_user_email()))
    for update;
    if found then
      update public.friendships set status = 'accepted', addressee = v_me, accepted_at = now() where id = v_f.id;
      perform private.notify(v_other, 'friend_accepted', v_me, null, v_f.id);
      return 'accepted';
    end if;
  end if;

  insert into public.friendships (requester, addressee, addressee_email)
  values (v_me, v_other, v_email)
  on conflict (requester, addressee_email) do update set created_at = now()
  returning * into v_f;
  if v_f.status = 'pending' and v_other is not null then
    delete from public.notifications where user_id = v_other and kind = 'friend_request' and ref_id = v_f.id;
    perform private.notify(v_other, 'friend_request', v_me, null, v_f.id);
  end if;
  return 'sent';
end;
$$;
revoke all on function public.add_friend(text) from public, anonymous;
grant execute on function public.add_friend(text) to authenticated;

-- Liste pour l'onglet Amis. state : friend | incoming (on me demande) | outgoing (j'ai demandé).
create or replace function public.my_friends()
returns table (friendship_id uuid, user_id uuid, name text, email text, state text, since timestamptz, books integer)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as uid, private.current_user_email() as mail)
  select f.id,
         case when f.requester = me.uid then f.addressee else f.requester end,
         case when f.requester = me.uid
              then coalesce(private.display_name(f.addressee), split_part(f.addressee_email, '@', 1))
              else private.display_name(f.requester) end,
         case when f.requester = me.uid then f.addressee_email
              else (select lower(u.email) from neon_auth."user" u where u.id = f.requester) end,
         case when f.status = 'accepted' then 'friend' when f.requester = me.uid then 'outgoing' else 'incoming' end,
         coalesce(f.accepted_at, f.created_at),
         case when f.status = 'accepted' then (
           select count(*)::integer from public.copies c
           left join public.shelves s on s.id = c.shelf_id
           left join public.cabinets k on k.id = s.cabinet_id
           where c.library_id in (select private.owned_library_ids(case when f.requester = me.uid then f.addressee else f.requester end))
             and not coalesce(k.hidden_from_friends, false)
         ) end
  from public.friendships f, me
  where f.requester = me.uid
     or f.addressee = me.uid
     or (f.addressee is null and f.status = 'pending' and f.addressee_email = me.mail)
  order by (f.status = 'pending' and f.requester <> me.uid) desc, 3;
$$;
revoke all on function public.my_friends() from public, anonymous;
grant execute on function public.my_friends() to authenticated;

create or replace function public.answer_friend(p_friendship_id uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
  v_f  public.friendships;
begin
  select * into v_f from public.friendships
  where id = p_friendship_id and status = 'pending'
    and (addressee = v_me or (addressee is null and addressee_email = private.current_user_email()))
  for update;
  if not found then
    raise exception 'not_found: demande introuvable' using errcode = 'P0002';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted', addressee = v_me, accepted_at = now() where id = v_f.id;
    perform private.notify(v_f.requester, 'friend_accepted', v_me, null, v_f.id);
  else
    delete from public.friendships where id = v_f.id;
  end if;
  delete from public.notifications where user_id = v_me and kind = 'friend_request' and ref_id = v_f.id;
end;
$$;
revoke all on function public.answer_friend(uuid, boolean) from public, anonymous;
grant execute on function public.answer_friend(uuid, boolean) to authenticated;

-- Retirer un ami ou annuler ma demande. Les prêts en cours restent (le livre doit revenir).
create or replace function public.remove_friend(p_friendship_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
begin
  delete from public.friendships
  where id = p_friendship_id and (requester = v_me or addressee = v_me);
  if not found then
    raise exception 'not_found: ami introuvable' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.remove_friend(uuid) from public, anonymous;
grant execute on function public.remove_friend(uuid) to authenticated;

-- 3. Prêts -----------------------------------------------------------------------------------------
create table if not exists public.loans (
  id             uuid primary key default gen_random_uuid(),
  copy_id        uuid not null references public.copies (id) on delete cascade,
  lender         uuid references neon_auth."user" (id) on delete set null,
  borrower       uuid references neon_auth."user" (id) on delete set null,
  borrower_name  text not null check (char_length(trim(borrower_name)) between 1 and 100),
  lent_on        date not null default current_date,
  returned_at    timestamptz,
  created_at     timestamptz not null default now()
);
create unique index if not exists loans_one_open_uniq on public.loans (copy_id) where returned_at is null;
create index if not exists loans_borrower_idx on public.loans (borrower) where returned_at is null;
alter table public.loans enable row level security;
revoke all on public.loans from public, anonymous, authenticated;

-- Prêter un exemplaire de ma bibliothèque : à un ami (p_friend) ou à une personne sans compte (p_name).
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
  return v_id;
end;
$$;
revoke all on function public.lend_copy(uuid, uuid, text, date) from public, anonymous;
grant execute on function public.lend_copy(uuid, uuid, text, date) to authenticated;

-- Le livre est revenu : il réapparaît à sa place (l'exemplaire n'a jamais quitté son étagère).
create or replace function public.return_loan(p_loan_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_loan public.loans;
  v_book uuid;
begin
  select l.* into v_loan from public.loans l join public.copies c on c.id = l.copy_id
  where l.id = p_loan_id and l.returned_at is null and c.library_id in (select private.my_library_ids())
  for update of l;
  if not found then
    raise exception 'not_found: prêt introuvable' using errcode = 'P0002';
  end if;
  update public.loans set returned_at = now() where id = v_loan.id;
  select book_id into v_book from public.copies where id = v_loan.copy_id;
  perform private.notify(v_loan.borrower, 'loan_returned', v_me, v_book, v_loan.id);
  update public.loan_requests set status = 'cancelled', answered_at = now()
  where copy_id = v_loan.copy_id and status = 'pending' and requester = v_loan.borrower;
end;
$$;
revoke all on function public.return_loan(uuid) from public, anonymous;
grant execute on function public.return_loan(uuid) to authenticated;

-- Prêts en cours d'une de mes bibliothèques (pour masquer ces livres des étagères).
create or replace function public.library_loans(p_library_id uuid)
returns table (loan_id uuid, copy_id uuid, borrower uuid, borrower_name text, lent_on date, return_asked timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_library_id is null or p_library_id not in (select private.my_library_ids()) then
    raise exception 'forbidden: bibliothèque introuvable' using errcode = '42501';
  end if;
  return query
    select l.id, l.copy_id, l.borrower, l.borrower_name, l.lent_on,
           (select max(n.created_at) from public.notifications n where n.kind = 'return_request' and n.ref_id = l.id)
    from public.loans l join public.copies c on c.id = l.copy_id
    where c.library_id = p_library_id and l.returned_at is null
    order by l.lent_on, l.created_at;
end;
$$;
revoke all on function public.library_loans(uuid) from public, anonymous;
grant execute on function public.library_loans(uuid) to authenticated;

-- Les livres que mes amis m'ont prêtés.
create or replace function public.my_borrowed()
returns table (loan_id uuid, lender uuid, lender_name text, lent_on date,
               book_id uuid, isbn text, title text, authors text[], cover_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.id, l.lender, private.display_name(l.lender), l.lent_on, b.id, b.isbn, b.title, b.authors, b.cover_url
  from public.loans l
  join public.copies c on c.id = l.copy_id
  join public.books b on b.id = c.book_id
  where l.borrower = private.current_user_id() and l.returned_at is null
  order by l.lent_on, l.created_at;
$$;
revoke all on function public.my_borrowed() from public, anonymous;
grant execute on function public.my_borrowed() to authenticated;

-- « Peux-tu me le rendre ? » : notification à l'ami qui a le livre (une par jour au plus).
create or replace function public.ask_return(p_loan_id uuid, p_message text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_loan public.loans;
  v_book uuid;
begin
  select l.* into v_loan from public.loans l join public.copies c on c.id = l.copy_id
  where l.id = p_loan_id and l.returned_at is null and c.library_id in (select private.my_library_ids());
  if not found then
    raise exception 'not_found: prêt introuvable' using errcode = 'P0002';
  end if;
  if v_loan.borrower is null then
    raise exception 'no_account: cette personne n''a pas de compte' using errcode = '23514';
  end if;
  if exists (select 1 from public.notifications n where n.kind = 'return_request' and n.ref_id = v_loan.id
             and n.created_at > now() - interval '1 day') then
    raise exception 'too_soon: demande déjà envoyée aujourd''hui' using errcode = '23505';
  end if;
  select book_id into v_book from public.copies where id = v_loan.copy_id;
  perform private.notify(v_loan.borrower, 'return_request', v_me, v_book, v_loan.id, p_message);
end;
$$;
revoke all on function public.ask_return(uuid, text) from public, anonymous;
grant execute on function public.ask_return(uuid, text) to authenticated;

-- Bibliothèque d'un ami (lecture seule) : ses bibliothèques, pièces, meubles non cachés et étagères.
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
    order by l.created_at, r.sort_order, k.sort_order, s.sort_order;
end;
$$;
revoke all on function public.friend_shelves(uuid) from public, anonymous;
grant execute on function public.friend_shelves(uuid) to authenticated;

-- Livres d'un ami, hors meubles cachés. lent = prêté en ce moment ; asked = je l'ai déjà demandé.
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
      and not coalesce(k.hidden_from_friends, false)
    order by c.created_at;
end;
$$;
revoke all on function public.friend_books(uuid) from public, anonymous;
grant execute on function public.friend_books(uuid) to authenticated;

-- 4. Demandes d'emprunt ------------------------------------------------------------------------------
create table if not exists public.loan_requests (
  id           uuid primary key default gen_random_uuid(),
  copy_id      uuid not null references public.copies (id) on delete cascade,
  requester    uuid not null references neon_auth."user" (id) on delete cascade,
  owner        uuid references neon_auth."user" (id) on delete set null,
  message      text check (char_length(message) <= 500),
  status       text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'cancelled')),
  created_at   timestamptz not null default now(),
  answered_at  timestamptz
);
create unique index if not exists loan_requests_open_uniq on public.loan_requests (copy_id, requester) where status = 'pending';
create index if not exists loan_requests_owner_idx on public.loan_requests (owner) where status = 'pending';
alter table public.loan_requests enable row level security;
revoke all on public.loan_requests from public, anonymous, authenticated;

-- « Je peux te l'emprunter ? » sur un livre visible d'un ami.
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
  if v_owner is null or not private.are_friends(v_me, v_owner)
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

-- Demandes reçues (à traiter) et envoyées (en attente).
create or replace function public.my_loan_requests()
returns table (request_id uuid, incoming boolean, copy_id uuid, other uuid, other_name text, message text,
               created_at timestamptz, book_id uuid, isbn text, title text, authors text[], cover_url text, lent boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with me as (select private.current_user_id() as uid)
  select q.id, q.owner = me.uid, q.copy_id,
         case when q.owner = me.uid then q.requester else q.owner end,
         private.display_name(case when q.owner = me.uid then q.requester else q.owner end),
         q.message, q.created_at, b.id, b.isbn, b.title, b.authors, b.cover_url,
         exists (select 1 from public.loans x where x.copy_id = q.copy_id and x.returned_at is null)
  from public.loan_requests q
  join public.copies c on c.id = q.copy_id
  join public.books b on b.id = c.book_id
  cross join me
  where q.status = 'pending' and (q.owner = me.uid or q.requester = me.uid)
  order by q.created_at;
$$;
revoke all on function public.my_loan_requests() from public, anonymous;
grant execute on function public.my_loan_requests() to authenticated;

-- Le propriétaire répond : oui = le prêt est créé (daté d'aujourd'hui) ; non = refus poli.
-- Le demandeur peut aussi annuler sa propre demande (p_accept = false).
create or replace function public.answer_loan_request(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_q    public.loan_requests;
  v_book uuid;
  v_loan uuid;
begin
  select * into v_q from public.loan_requests where id = p_request_id and status = 'pending' for update;
  if not found or (v_q.owner is distinct from v_me and v_q.requester <> v_me) then
    raise exception 'not_found: demande introuvable' using errcode = 'P0002';
  end if;
  select book_id into v_book from public.copies where id = v_q.copy_id;
  if v_q.requester = v_me and v_q.owner is distinct from v_me then
    if p_accept then
      raise exception 'forbidden: seul le propriétaire accepte' using errcode = '42501';
    end if;
    update public.loan_requests set status = 'cancelled', answered_at = now() where id = v_q.id;
    delete from public.notifications where kind = 'borrow_request' and ref_id = v_q.id;
    return null;
  end if;
  if p_accept then
    v_loan := public.lend_copy(v_q.copy_id, v_q.requester, null, null);
    update public.loan_requests set status = 'accepted', answered_at = now() where id = v_q.id;
    -- lend_copy a prévenu l'emprunteur (loan_new) ; on remplace par « demande acceptée ».
    delete from public.notifications where kind = 'loan_new' and ref_id = v_loan;
    perform private.notify(v_q.requester, 'borrow_accepted', v_me, v_book, v_loan);
  else
    update public.loan_requests set status = 'declined', answered_at = now() where id = v_q.id;
    perform private.notify(v_q.requester, 'borrow_declined', v_me, v_book, v_q.id);
  end if;
  update public.notifications set read_at = coalesce(read_at, now())
  where user_id = v_me and kind = 'borrow_request' and ref_id = v_q.id;
  return v_loan;
end;
$$;
revoke all on function public.answer_loan_request(uuid, boolean) from public, anonymous;
grant execute on function public.answer_loan_request(uuid, boolean) to authenticated;

-- Notifications : les 50 dernières, puis tout marquer lu.
create or replace function public.my_notifications()
returns table (id uuid, kind text, actor_name text, book_title text, ref_id uuid, message text,
               created_at timestamptz, read boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.kind, private.display_name(n.actor), b.title, n.ref_id, n.message, n.created_at, n.read_at is not null
  from public.notifications n
  left join public.books b on b.id = n.book_id
  where n.user_id = private.current_user_id()
  order by n.created_at desc
  limit 50;
$$;
revoke all on function public.my_notifications() from public, anonymous;
grant execute on function public.my_notifications() to authenticated;

-- Pastille de l'onglet Amis : notifications non lues + demandes à traiter.
create or replace function public.unread_count()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select ((select count(*) from public.notifications n where n.user_id = private.current_user_id() and n.read_at is null)
        -- demandes d'ami faites avant la création de mon compte (pas de notification pour elles)
        + (select count(*) from public.friendships f
           where f.status = 'pending' and f.addressee is null and f.addressee_email = private.current_user_email()))::integer;
$$;
revoke all on function public.unread_count() from public, anonymous;
grant execute on function public.unread_count() to authenticated;

create or replace function public.mark_notifications_read()
returns void
language sql
security definer
set search_path = ''
as $$
  update public.notifications set read_at = now()
  where user_id = private.current_user_id() and read_at is null;
  delete from public.notifications
  where user_id = private.current_user_id() and created_at < now() - interval '180 days';
$$;
revoke all on function public.mark_notifications_read() from public, anonymous;
grant execute on function public.mark_notifications_read() to authenticated;

-- 6. « Lu » --------------------------------------------------------------------------------------
create table if not exists public.reads (
  user_id  uuid not null references neon_auth."user" (id) on delete cascade,
  book_id  uuid not null references public.books (id) on delete cascade,
  read_on  date not null default current_date,
  primary key (user_id, book_id)
);
alter table public.reads enable row level security;
revoke all on public.reads from public, anonymous, authenticated;

create or replace function public.my_reads()
returns table (book_id uuid, read_on date)
language sql
stable
security definer
set search_path = ''
as $$
  select r.book_id, r.read_on from public.reads r where r.user_id = private.current_user_id();
$$;
revoke all on function public.my_reads() from public, anonymous;
grant execute on function public.my_reads() to authenticated;

create or replace function public.set_read(p_book_id uuid, p_read boolean)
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
  if p_read then
    insert into public.reads (user_id, book_id) values (v_me, p_book_id) on conflict do nothing;
  else
    delete from public.reads where user_id = v_me and book_id = p_book_id;
  end if;
end;
$$;
revoke all on function public.set_read(uuid, boolean) from public, anonymous;
grant execute on function public.set_read(uuid, boolean) to authenticated;

-- 7. Administration ----------------------------------------------------------------------------------
-- Comptes et chiffres (jamais le détail des livres d'un compte).
create or replace function public.admin_users()
returns table (user_id uuid, name text, email text, verified boolean, is_admin boolean,
               books integer, friends integer, loans integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  return query
    select u.id, private.display_name(u.id), lower(u.email), u."emailVerified",
           exists (select 1 from private.admins a where a.user_id = u.id),
           (select count(*)::integer from public.copies c where c.library_id in (select private.owned_library_ids(u.id))),
           (select count(*)::integer from private.friend_ids(u.id)),
           (select count(*)::integer from public.loans l where l.lender = u.id and l.returned_at is null)
    from neon_auth."user" u
    order by 6 desc, 2;
end;
$$;
revoke all on function public.admin_users() from public, anonymous;
grant execute on function public.admin_users() to authenticated;

create or replace function public.admin_stats()
returns table (users integer, books integer, copies integer, friendships integer, open_loans integer,
               pending_requests integer, missing_open integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  return query select
    (select count(*)::integer from neon_auth."user"),
    (select count(*)::integer from public.books),
    (select count(*)::integer from public.copies),
    (select count(*)::integer from public.friendships where status = 'accepted'),
    (select count(*)::integer from public.loans where returned_at is null),
    (select count(*)::integer from public.loan_requests where status = 'pending'),
    (select count(distinct isbn)::integer from public.missing_reports where resolved_at is null);
end;
$$;
revoke all on function public.admin_stats() from public, anonymous;
grant execute on function public.admin_stats() to authenticated;

-- Annonce à tous les comptes (notification « announcement »). Renvoie le nombre de destinataires.
create or replace function public.admin_announce(p_message text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me  uuid := private.current_user_id();
  v_msg text := nullif(left(trim(coalesce(p_message, '')), 500), '');
  v_n   integer;
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  if v_msg is null then
    raise exception 'bad_input: message vide' using errcode = '23514';
  end if;
  insert into public.notifications (user_id, kind, actor, message)
  select u.id, 'announcement', v_me, v_msg from neon_auth."user" u;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.admin_announce(text) from public, anonymous;
grant execute on function public.admin_announce(text) to authenticated;
