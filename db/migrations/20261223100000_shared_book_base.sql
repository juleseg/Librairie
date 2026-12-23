-- Base commune des livres (0.22.0, demande de Jules, D-041).
--   1. fiche complète dans public.books (éditeur, année, collection, résumé) : les catalogues extérieurs
--      ne sont interrogés qu'une fois par livre, pour tous les comptes ;
--   2. ISBN obligatoire pour toute nouvelle fiche ;
--   3. save_book_details() : l'appli y range ce que les catalogues ont répondu (champs vides seulement) ;
--   4. update_book() : correction d'une fiche par un utilisateur, visible par tous ;
--   5. private.book_edits : historique de chaque modification (qui, quand, avant, après).
-- Serveur du NAS seulement : ne pas appliquer sur Neon.

-- 1. Fiche complète -------------------------------------------------------------------------------
alter table public.books
  add column publisher      text check (char_length(publisher) between 1 and 200),
  add column published_year integer check (published_year between 1000 and 2200),
  add column collection     text check (char_length(collection) between 1 and 300),
  add column summary        text check (char_length(summary) between 1 and 8000),
  add column summary_source text check (summary_source in ('bnf', 'openlibrary', 'googlebooks', 'manual')),
  add column details_at     timestamptz;   -- catalogues déjà interrogés pour ces champs (même sans résultat)

-- 2. ISBN obligatoire -----------------------------------------------------------------------------
-- NOT VALID : les anciennes fiches sans ISBN restent lisibles ; elles le reçoivent par update_book().
alter table public.books
  add constraint books_isbn_required check (isbn is not null) not valid;

create or replace function private.valid_isbn13(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p ~ '^97[89][0-9]{10}$'
    and (select sum(substr(p, i, 1)::integer * case when i % 2 = 0 then 3 else 1 end)
         from generate_series(1, 13) i) % 10 = 0, false);
$$;
revoke all on function private.valid_isbn13(text) from public;

-- 5. Historique -----------------------------------------------------------------------------------
create table private.book_edits (
  id         bigint generated always as identity primary key,
  book_id    uuid not null references public.books (id) on delete cascade,
  user_id    uuid references neon_auth."user" (id) on delete set null,
  edited_at  timestamptz not null default now(),
  changes    jsonb not null   -- { champ: { "old": …, "new": … } }
);
create index book_edits_book_idx on private.book_edits (book_id, edited_at desc);
create index book_edits_user_idx on private.book_edits (user_id);
revoke all on private.book_edits from public, authenticated;

create or replace function private.log_book_edit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changes jsonb;
begin
  select jsonb_object_agg(n.key, jsonb_build_object('old', o.value, 'new', n.value)) into v_changes
  from jsonb_each(to_jsonb(new)) n
  join jsonb_each(to_jsonb(old)) o on o.key = n.key
  where n.value is distinct from o.value and n.key <> 'details_at';
  if v_changes is not null then
    insert into private.book_edits (book_id, user_id, changes)
    values (new.id, private.current_user_id(), v_changes);
  end if;
  return null;
end;
$$;
revoke all on function private.log_book_edit() from public;

create trigger books_log_edit after update on public.books
  for each row execute function private.log_book_edit();

-- Qui peut toucher à une fiche : un compte qui a le livre dans une de ses librairies.
create or replace function private.has_book(p_book_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.copies c
    where c.book_id = p_book_id and c.library_id in (select private.my_library_ids()));
$$;
revoke all on function private.has_book(uuid) from public;

-- 3. Réponse des catalogues -----------------------------------------------------------------------
-- Ne remplit que les champs vides, et une seule fois (details_at) : une correction n'est jamais écrasée,
-- et un champ vidé exprès ne revient pas. p_done = false : un catalogue n'a pas répondu, on réessaiera.
create or replace function public.save_book_details(
  p_book_id uuid, p_publisher text default null, p_year integer default null, p_collection text default null,
  p_summary text default null, p_summary_source text default null, p_done boolean default true)
returns public.books
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book    public.books;
  v_summary text := nullif(left(trim(p_summary), 8000), '');
begin
  if not private.has_book(p_book_id) then
    raise exception 'forbidden: ce livre n''est pas dans tes librairies' using errcode = '42501';
  end if;
  select * into v_book from public.books where id = p_book_id for update;
  if v_book.isbn is null or v_book.details_at is not null then
    return v_book;
  end if;
  update public.books b set
    publisher      = coalesce(b.publisher, nullif(left(trim(p_publisher), 200), '')),
    published_year = coalesce(b.published_year, case when p_year between 1000 and 2200 then p_year end),
    collection     = coalesce(b.collection, nullif(left(trim(p_collection), 300), '')),
    summary        = coalesce(b.summary, v_summary),
    summary_source = case when b.summary is null and v_summary is not null
                          then case when p_summary_source in ('bnf', 'openlibrary', 'googlebooks') then p_summary_source end
                          else b.summary_source end,
    details_at     = case when p_done then now() end
  where b.id = p_book_id
  returning * into v_book;
  return v_book;
end;
$$;
revoke all on function public.save_book_details(uuid, text, integer, text, text, text, boolean) from public, anonymous;
grant execute on function public.save_book_details(uuid, text, integer, text, text, text, boolean) to authenticated;

-- 4. Correction par un utilisateur ----------------------------------------------------------------
-- p_changes : seulement les champs modifiés, parmi title, authors, pages, publisher, published_year,
-- collection, summary, isbn (texte vide ou null = champ vidé). Renvoie la fiche à jour.
-- isbn : seulement pour une ancienne fiche qui n'en a pas. S'il est déjà connu, l'ancienne fiche est
-- fondue dans la fiche commune (exemplaires, « Lu », notifications) et c'est celle-ci qui est renvoyée.
create or replace function public.update_book(p_book_id uuid, p_changes jsonb)
returns public.books
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_book   public.books;
  v_other  uuid;
  v_isbn   text;
  v_auth   text[];
begin
  if not private.has_book(p_book_id) then
    raise exception 'forbidden: ce livre n''est pas dans tes librairies' using errcode = '42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then
    raise exception 'bad_input: modifications attendues' using errcode = '23514';
  end if;
  select * into v_book from public.books where id = p_book_id for update;

  if v_book.isbn is null then
    v_isbn := regexp_replace(coalesce(p_changes ->> 'isbn', ''), '[^0-9]', '', 'g');
    if not private.valid_isbn13(v_isbn) then
      raise exception 'isbn_required: ISBN valide obligatoire' using errcode = '23514';
    end if;
    select id into v_other from public.books where isbn = v_isbn;
    if v_other is not null then
      if exists (select 1 from public.copies c where c.book_id = p_book_id
                 and c.library_id not in (select private.my_library_ids())) then
        raise exception 'forbidden: fiche utilisée par d''autres comptes' using errcode = '42501';
      end if;
      update public.copies set book_id = v_other where book_id = p_book_id;
      insert into public.reads (user_id, book_id, read_on)
        select user_id, v_other, read_on from public.reads where book_id = p_book_id
        on conflict do nothing;
      update public.notifications set book_id = v_other where book_id = p_book_id;
      delete from public.books where id = p_book_id;
      select * into v_book from public.books where id = v_other;
      return v_book;
    end if;
  elsif p_changes ? 'isbn' and p_changes ->> 'isbn' is distinct from v_book.isbn then
    raise exception 'bad_input: l''ISBN d''une fiche ne change pas' using errcode = '23514';
  end if;

  if p_changes ? 'title' and nullif(trim(p_changes ->> 'title'), '') is null then
    raise exception 'title_empty: titre obligatoire' using errcode = '23514';
  end if;
  if p_changes ? 'authors' then
    if jsonb_typeof(p_changes -> 'authors') <> 'array' then
      raise exception 'bad_input: auteurs attendus en liste' using errcode = '23514';
    end if;
    select coalesce(array_agg(left(trim(a), 200) order by n), '{}') into v_auth
    from jsonb_array_elements_text(p_changes -> 'authors') with ordinality x(a, n)
    where trim(a) <> '' and n <= 20;
  end if;

  update public.books b set
    isbn           = coalesce(b.isbn, v_isbn),
    title          = case when p_changes ? 'title' then left(trim(p_changes ->> 'title'), 500) else b.title end,
    authors        = case when p_changes ? 'authors' then v_auth else b.authors end,
    pages          = case when p_changes ? 'pages' then nullif(p_changes ->> 'pages', '')::integer else b.pages end,
    publisher      = case when p_changes ? 'publisher' then nullif(left(trim(p_changes ->> 'publisher'), 200), '') else b.publisher end,
    published_year = case when p_changes ? 'published_year' then nullif(p_changes ->> 'published_year', '')::integer else b.published_year end,
    collection     = case when p_changes ? 'collection' then nullif(left(trim(p_changes ->> 'collection'), 300), '') else b.collection end,
    summary        = case when p_changes ? 'summary' then nullif(left(trim(p_changes ->> 'summary'), 8000), '') else b.summary end,
    summary_source = case when p_changes ? 'summary'
                          then case when nullif(trim(p_changes ->> 'summary'), '') is not null then 'manual' end
                          else b.summary_source end
  where b.id = p_book_id
  returning * into v_book;
  return v_book;
end;
$$;
revoke all on function public.update_book(uuid, jsonb) from public, anonymous;
grant execute on function public.update_book(uuid, jsonb) to authenticated;
