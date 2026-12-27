-- Prêts à quelqu'un hors de l'appli : note, correction, noms déjà saisis, vie privée (0.25.0, ticket 4).
-- Le prêt à une personne sans compte existe depuis 0.11.0 (loans.borrower null, borrower_name saisi).
-- Cette migration ajoute seulement ; aucune ligne existante n'est modifiée.
--   1. loans.note : note facultative, prêts hors appli seulement ;
--   2. nom et note d'un prêt hors appli : lisibles par la personne à qui est le livre (copies.added_by)
--      et par celle qui a noté le prêt, pas par les autres personnes d'un meuble partagé ni par les amis ;
--   3. les mêmes personnes, et elles seules, corrigent ce prêt ou le marquent rendu.
-- Les prêts entre amis ne changent pas.

alter table public.loans add column if not exists note text check (char_length(note) <= 500);

-- Qui gère un prêt. Livre sans auteur d'ajout connu : le propriétaire de la librairie.
create or replace function private.manages_loan(p_loan public.loans, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_loan.borrower is not null
      or coalesce(p_loan.lender = p_user, false)
      or exists (select 1 from public.copies c where c.id = p_loan.copy_id
                 and coalesce(c.added_by, private.library_owner(c.library_id)) = p_user);
$$;
revoke all on function private.manages_loan(public.loans, uuid) from public;

-- Nom ou note saisis : espaces (même insécables) réduits ; vide = null.
create or replace function private.clean_loan_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(regexp_replace(coalesce(p_name, ''), '[\s\u00a0\u200b\u202f\ufeff]+', ' ', 'g')), '');
$$;
revoke all on function private.clean_loan_name(text) from public;

-- Prêter : un paramètre de plus (p_note). L'ancienne forme à 4 paramètres est remplacée, pas doublée :
-- PostgREST ne saurait pas laquelle appeler. Les appels à 4 paramètres marchent toujours.
drop function if exists public.lend_copy(uuid, uuid, text, date);
create or replace function public.lend_copy(p_copy_id uuid, p_friend uuid default null, p_name text default null, p_date date default null,
                                            p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_copy public.copies;
  v_name text := private.clean_loan_name(p_name);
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
  insert into public.loans (copy_id, lender, borrower, borrower_name, lent_on, note)
  values (p_copy_id, v_me, p_friend, left(v_name, 100), coalesce(p_date, current_date),
          case when p_friend is null then nullif(left(btrim(p_note), 500), '') end)
  returning id into v_id;
  perform private.notify(p_friend, 'loan_new', v_me, v_copy.book_id, v_id);
  if v_copy.added_by is not null and v_copy.added_by <> v_me and v_copy.added_by is distinct from p_friend
     and exists (select 1 from public.library_members m where m.library_id = v_copy.library_id and m.user_id = v_copy.added_by) then
    perform private.notify(v_copy.added_by, 'lent_your_book', v_me, v_copy.book_id, v_id, left(v_name, 100));
  end if;
  return v_id;
end;
$$;
revoke all on function public.lend_copy(uuid, uuid, text, date, text) from public, anonymous;
grant execute on function public.lend_copy(uuid, uuid, text, date, text) to authenticated;

-- Corriger le nom ou la note d'un prêt hors appli en cours.
create or replace function public.update_loan(p_loan_id uuid, p_name text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_name text := left(private.clean_loan_name(p_name), 100);
  v_loan public.loans;
begin
  select l.* into v_loan from public.loans l join public.copies c on c.id = l.copy_id
  where l.id = p_loan_id and l.returned_at is null and l.borrower is null
    and c.library_id in (select private.my_library_ids()) and private.manages_loan(l, v_me)
  for update of l;
  if not found then
    raise exception 'not_found: prêt introuvable' using errcode = 'P0002';
  end if;
  if v_name is null then
    raise exception 'bad_name: indique à qui tu prêtes le livre' using errcode = '23514';
  end if;
  update public.loans set borrower_name = v_name, note = nullif(left(btrim(p_note), 500), '') where id = v_loan.id;
  update public.notifications set message = v_name where kind = 'lent_your_book' and ref_id = v_loan.id;
end;
$$;
revoke all on function public.update_loan(uuid, text, text) from public, anonymous;
grant execute on function public.update_loan(uuid, text, text) to authenticated;

-- Noms déjà saisis par moi (prêts hors appli, rendus ou non), le plus récent d'abord.
create or replace function public.my_loan_names()
returns table (name text)
language sql
stable
security definer
set search_path = ''
as $$
  select l.borrower_name from public.loans l
  where l.lender = private.current_user_id() and l.borrower is null
  group by l.borrower_name
  order by max(l.created_at) desc
  limit 50;
$$;
revoke all on function public.my_loan_names() from public, anonymous;
grant execute on function public.my_loan_names() to authenticated;

-- Rendu : prêt hors appli, seulement par qui le gère.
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
    and private.manages_loan(l, v_me)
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

-- Prêts en cours : deux colonnes de plus. Nom et note à null pour qui ne gère pas un prêt hors appli.
drop function if exists public.library_loans(uuid);
create function public.library_loans(p_library_id uuid)
returns table (loan_id uuid, copy_id uuid, borrower uuid, borrower_name text, lent_on date, return_asked timestamptz,
               note text, can_manage boolean)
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
    select l.id, l.copy_id, l.borrower, case when g.ok then l.borrower_name end, l.lent_on,
           (select max(n.created_at) from public.notifications n where n.kind = 'return_request' and n.ref_id = l.id),
           case when g.ok then l.note end, g.ok
    from public.loans l join public.copies c on c.id = l.copy_id
    cross join lateral (select private.manages_loan(l, private.current_user_id()) as ok) g
    where c.library_id = p_library_id and l.returned_at is null
    order by l.lent_on, l.created_at;
end;
$$;
revoke all on function public.library_loans(uuid) from public, anonymous;
grant execute on function public.library_loans(uuid) to authenticated;
