-- 3. Catalogue commun (books) et exemplaires (copies)
-- books : partagé entre tous les comptes connectés. Lecture et ajout pour tous, ni modification ni suppression.
-- cover_url : construite par le front à partir de l'identifiant de couverture Open Library
--   (https://covers.openlibrary.org/b/id/<cover_i>-M.jpg), jamais à partir de l'ISBN.
-- copies : un exemplaire physique dans une librairie. shelf_id vide = livre non rangé (Q-05).
-- thickness_cm : épaisseur saisie à la main, prioritaire sur l'estimation (D-004).

create table public.books (
  id          uuid primary key default gen_random_uuid(),
  isbn        text unique check (isbn ~ '^[0-9]{13}$'),
  title       text not null check (char_length(trim(title)) between 1 and 500),
  authors     text[] not null default '{}',
  cover_url   text check (cover_url ~ '^https://'),
  pages       integer check (pages between 1 and 20000),
  source      text not null default 'manual' check (source in ('openlibrary', 'googlebooks', 'manual')),
  created_at  timestamptz not null default now()
);

create table public.copies (
  id            uuid primary key default gen_random_uuid(),
  library_id    uuid not null references public.libraries (id) on delete cascade,
  book_id       uuid not null references public.books (id) on delete restrict,
  shelf_id      uuid references public.shelves (id) on delete set null,
  position      integer check (position >= 0),
  thickness_cm  numeric(5, 2) check (thickness_cm > 0 and thickness_cm <= 100),
  added_by      uuid default private.current_user_id() references auth.users (id) on delete set null,
  created_at    timestamptz not null default now()
);

create index copies_library_id_idx on public.copies (library_id);
create index copies_book_id_idx on public.copies (book_id);
create index copies_shelf_id_idx on public.copies (shelf_id, position);
create index copies_added_by_idx on public.copies (added_by);

-- Un exemplaire ne peut être rangé que sur une étagère de sa propre librairie.
create or replace function private.check_copy_shelf()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.shelf_id is not null
     and private.library_of_shelf(new.shelf_id) is distinct from new.library_id then
    raise exception 'Cette étagère n''appartient pas à la librairie de l''exemplaire' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.check_copy_shelf() from public;

create trigger copies_check_shelf before insert or update of library_id, shelf_id on public.copies
  for each row execute function private.check_copy_shelf();

-- Droits
revoke all on public.books from public, anon, authenticated;
revoke all on public.copies from public, anon, authenticated;

grant select on public.books to authenticated;
grant insert (id, isbn, title, authors, cover_url, pages, source) on public.books to authenticated;
grant all on public.books to service_role;

grant select, delete on public.copies to authenticated;
grant insert (id, library_id, book_id, shelf_id, position, thickness_cm) on public.copies to authenticated;
grant update (library_id, shelf_id, position, thickness_cm) on public.copies to authenticated;
grant all on public.copies to service_role;

-- RLS
alter table public.books enable row level security;
alter table public.copies enable row level security;

create policy books_select on public.books for select to authenticated
  using (true);
create policy books_insert on public.books for insert to authenticated
  with check ((select private.current_user_id()) is not null);

create policy copies_select on public.copies for select to authenticated
  using (library_id in (select private.my_library_ids()));
create policy copies_insert on public.copies for insert to authenticated
  with check (
    library_id in (select private.my_library_ids())
    and added_by = (select private.current_user_id())
  );
create policy copies_update on public.copies for update to authenticated
  using (library_id in (select private.my_library_ids()))
  with check (library_id in (select private.my_library_ids()));
create policy copies_delete on public.copies for delete to authenticated
  using (library_id in (select private.my_library_ids()));
