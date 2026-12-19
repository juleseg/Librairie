-- 10. Catalogue de la BnF et signalement des livres introuvables (0.9.0)
--   1. books.source accepte 'bnf' (fiche venue du catalogue général de la BnF) ;
--   2. private.admins : comptes administrateurs (ajoutés à la main, voir DATABASE.md § Administration) ;
--   3. public.missing_reports : ISBN signalés « introuvable » par les utilisateurs ;
--   4. fonctions appelées par l'appli : report_missing(), am_i_admin(),
--      missing_report_list(), resolve_missing_report().

-- 1. Source BnF -----------------------------------------------------------------------------------
alter table public.books drop constraint if exists books_source_check;
alter table public.books
  add constraint books_source_check check (source in ('bnf', 'openlibrary', 'googlebooks', 'manual'));

-- 2. Administrateurs ------------------------------------------------------------------------------
create table if not exists private.admins (
  user_id    uuid primary key references neon_auth."user" (id) on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.admins from public, authenticated;

create or replace function public.am_i_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.admins a where a.user_id = private.current_user_id());
$$;
revoke all on function public.am_i_admin() from public;
grant execute on function public.am_i_admin() to authenticated;

-- 3. Signalements ---------------------------------------------------------------------------------
-- Un signalement par compte et par ISBN ; un nouveau signalement remet la date et la note à jour.
-- Accès uniquement par les fonctions ci-dessous (aucun droit direct sur la table).
create table if not exists public.missing_reports (
  isbn        text not null check (isbn ~ '^[0-9]{13}$'),
  user_id     uuid not null references neon_auth."user" (id) on delete cascade,
  note        text check (char_length(note) <= 500),
  created_at  timestamptz not null default now(),
  resolved_at timestamptz,
  primary key (isbn, user_id)
);
alter table public.missing_reports enable row level security;
revoke all on public.missing_reports from public, anonymous, authenticated;

create or replace function public.report_missing(p_isbn text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := private.current_user_id();
begin
  if uid is null then
    raise exception 'not_authenticated: connexion requise' using errcode = '42501';
  end if;
  insert into public.missing_reports (isbn, user_id, note)
  values (p_isbn, uid, nullif(left(trim(p_note), 500), ''))
  on conflict (isbn, user_id) do update
    set created_at = now(), resolved_at = null,
        note = coalesce(excluded.note, public.missing_reports.note);
end;
$$;
revoke all on function public.report_missing(text, text) from public;
grant execute on function public.report_missing(text, text) to authenticated;

-- Liste pour la page d'administration : un ISBN par ligne, avec ce que la base en sait aujourd'hui.
create or replace function public.missing_report_list()
returns table (
  isbn text, reports bigint, first_at timestamptz, last_at timestamptz, notes text[],
  resolved boolean, book_title text, book_source text
)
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
    select r.isbn, count(*), min(r.created_at), max(r.created_at),
           array_remove(array_agg(distinct r.note), null),
           bool_and(r.resolved_at is not null), b.title, b.source
    from public.missing_reports r
    left join public.books b on b.isbn = r.isbn
    group by r.isbn, b.title, b.source
    order by bool_and(r.resolved_at is not null), max(r.created_at) desc;
end;
$$;
revoke all on function public.missing_report_list() from public;
grant execute on function public.missing_report_list() to authenticated;

create or replace function public.resolve_missing_report(p_isbn text, p_resolved boolean default true)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  update public.missing_reports
     set resolved_at = case when p_resolved then now() end
   where isbn = p_isbn;
end;
$$;
revoke all on function public.resolve_missing_report(text, boolean) from public;
grant execute on function public.resolve_missing_report(text, boolean) to authenticated;
