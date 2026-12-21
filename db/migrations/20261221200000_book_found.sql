-- Livre introuvable retrouvé (A-librairie-1, contrat contrats/librairie.md du dashboard nuagepean).
-- Quand l'admin valide dans le dashboard une fiche trouvée pour un ISBN signalé, le dashboard appelle
-- admin_book_found : la fiche du catalogue est créée (ou complète une fiche saisie à la main), le livre
-- arrive dans « À ranger » de chaque compte qui l'avait signalé et ne l'a pas déjà, les signalements
-- passent en traités et chaque compte reçoit une notification « book_found ».
-- Serveur du NAS seulement : ne pas appliquer sur Neon.

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('friend_request', 'friend_accepted', 'borrow_request', 'borrow_accepted', 'borrow_declined',
                  'return_request', 'loan_new', 'loan_returned', 'announcement', 'shared_with_you', 'lent_your_book',
                  'book_found'));

-- Renvoie le nombre de comptes chez qui le livre a été ajouté dans « À ranger ».
-- p_source : catalogue de la fiche (contrainte books_source_check, « manual » refusé).
create or replace function public.admin_book_found(
  p_isbn text, p_title text, p_authors text[] default '{}', p_cover_url text default null,
  p_pages integer default null, p_source text default 'bnf')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_isbn  text := regexp_replace(coalesce(p_isbn, ''), '[^0-9]', '', 'g');
  v_title text := nullif(left(trim(coalesce(p_title, '')), 500), '');
  v_auth  text[] := coalesce((select array_agg(left(trim(a), 200)) from unnest(p_authors) a
                              where nullif(trim(a), '') is not null), '{}');
  v_cover text := case when p_cover_url ~ '^https://' then p_cover_url end;
  v_pages integer := case when p_pages between 1 and 20000 then p_pages end;
  v_book  uuid;
  v_src   text;
  v_n     integer := 0;
  r       record;
  v_lib   uuid;
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  if v_isbn !~ '^[0-9]{13}$' or v_title is null or coalesce(p_source, 'manual') = 'manual' then
    raise exception 'bad_input: ISBN, titre et catalogue requis' using errcode = '23514';
  end if;

  -- Fiche : créée, ou complétée si elle avait été saisie à la main ; une fiche de catalogue reste telle quelle
  -- (seuls la couverture et le nombre de pages manquants sont ajoutés).
  select b.id, b.source into v_book, v_src from public.books b where b.isbn = v_isbn for update;
  if v_book is null then
    insert into public.books (isbn, title, authors, cover_url, pages, source)
    values (v_isbn, v_title, v_auth, v_cover, v_pages, p_source)
    returning id into v_book;
  elsif v_src = 'manual' then
    update public.books
      set title = v_title, authors = case when cardinality(v_auth) > 0 then v_auth else authors end,
          cover_url = coalesce(v_cover, cover_url), pages = coalesce(v_pages, pages), source = p_source
      where id = v_book;
  else
    update public.books
      set cover_url = coalesce(cover_url, v_cover), pages = coalesce(pages, v_pages)
      where id = v_book;
  end if;

  -- Chaque signaleur dont le signalement est ouvert : dans « À ranger » de sa librairie personnelle,
  -- sauf s'il a déjà ce livre dans une de ses librairies (saisi à la main, par exemple).
  for r in
    select m.user_id from public.missing_reports m where m.isbn = v_isbn and m.resolved_at is null
  loop
    v_lib := private.personal_library(r.user_id);
    if v_lib is not null and not exists (
      select 1 from public.copies c join public.library_members lm on lm.library_id = c.library_id
      where c.book_id = v_book and lm.user_id = r.user_id
    ) then
      insert into public.copies (library_id, book_id, shelf_id, added_by) values (v_lib, v_book, null, r.user_id);
      v_n := v_n + 1;
    end if;
    perform private.notify(r.user_id, 'book_found', null, v_book, null, null);
  end loop;

  update public.missing_reports set resolved_at = now() where isbn = v_isbn and resolved_at is null;
  return v_n;
end;
$$;
revoke all on function public.admin_book_found(text, text, text[], text, integer, text) from public, anonymous;
grant execute on function public.admin_book_found(text, text, text[], text, integer, text) to authenticated;
