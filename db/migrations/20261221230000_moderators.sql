-- 0.20.0 : rôle « modérateur » (demande de Jules du 21/12, contrat contrats/librairie.md du dashboard).
-- Un modérateur traite les livres introuvables depuis le dashboard : liste des signalements, « Qui l'a signalé ? »,
-- marquer traité, valider une fiche trouvée (admin_book_found). Il ne voit pas les comptes ni les statistiques,
-- n'envoie pas d'annonce et ne nomme personne : ces fonctions restent réservées aux administrateurs.
-- Signatures inchangées (seul le contrôle d'accès des 4 fonctions des introuvables s'élargit).

-- 1. Table des modérateurs (comme private.admins) ---------------------------------------------------
create table if not exists private.moderators (
  user_id    uuid primary key references neon_auth."user" (id) on delete cascade,
  created_at timestamptz not null default now()
);
revoke all on private.moderators from public, authenticated;

-- Administrateur ou modérateur.
create or replace function private.is_staff()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.admins a where a.user_id = private.current_user_id())
      or exists (select 1 from private.moderators m where m.user_id = private.current_user_id());
$$;
revoke all on function private.is_staff() from public;
grant execute on function private.is_staff() to authenticated;

-- 2. Rôle du compte connecté : 'admin', 'moderator' ou null (pour que le dashboard montre les bons écrans).
create or replace function public.admin_my_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from private.admins a where a.user_id = private.current_user_id()) then 'admin'
    when exists (select 1 from private.moderators m where m.user_id = private.current_user_id()) then 'moderator'
  end;
$$;
revoke all on function public.admin_my_role() from public, anonymous;
grant execute on function public.admin_my_role() to authenticated;

-- 3. Nommer ou retirer un modérateur (administrateurs seulement). Renvoie true si quelque chose a changé.
create or replace function public.admin_set_moderator(p_user uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  if p_user is null or not exists (select 1 from neon_auth."user" u where u.id = p_user) then
    raise exception 'compte introuvable' using errcode = 'P0001', hint = 'gone';
  end if;
  if coalesce(p_on, false) then
    insert into private.moderators (user_id) values (p_user) on conflict do nothing;
  else
    delete from private.moderators m where m.user_id = p_user;
  end if;
  get diagnostics v_n = row_count;
  return v_n > 0;
end;
$$;
revoke all on function public.admin_set_moderator(uuid, boolean) from public, anonymous;
grant execute on function public.admin_set_moderator(uuid, boolean) to authenticated;

-- 4. Liste des modérateurs (administrateurs seulement).
create or replace function public.admin_moderators()
returns table (user_id uuid, name text, email text, since timestamptz)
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
    select u.id, u.name, u.email, m.created_at
      from private.moderators m join neon_auth."user" u on u.id = m.user_id
     order by m.created_at;
end;
$$;
revoke all on function public.admin_moderators() from public, anonymous;
grant execute on function public.admin_moderators() to authenticated;

-- 5. Livres introuvables : ouverts aux modérateurs (corps inchangés, seul le contrôle change).
create or replace function public.missing_report_list()
 RETURNS TABLE(isbn text, reports bigint, first_at timestamp with time zone, last_at timestamp with time zone, notes text[], resolved boolean, book_title text, book_source text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_staff() then
    raise exception 'forbidden: réservé aux administrateurs et modérateurs' using errcode = '42501';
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
$function$
;
create or replace function public.resolve_missing_report(p_isbn text, p_resolved boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_staff() then
    raise exception 'forbidden: réservé aux administrateurs et modérateurs' using errcode = '42501';
  end if;
  update public.missing_reports
     set resolved_at = case when p_resolved then now() end
   where isbn = p_isbn;
end;
$function$
;
create or replace function public.admin_missing_reporters(p_isbn text)
 RETURNS TABLE(user_id uuid, name text, email text, note text, reported_at timestamp with time zone, resolved_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_staff() then
    raise exception 'forbidden: réservé aux administrateurs et modérateurs' using errcode = '42501';
  end if;
  return query
    select r.user_id, u.name, u.email, r.note, r.created_at, r.resolved_at
    from public.missing_reports r
    join neon_auth."user" u on u.id = r.user_id
    where r.isbn = trim(p_isbn)
    order by r.created_at desc;
end;
$function$
;
create or replace function public.admin_book_found(p_isbn text, p_title text, p_authors text[] DEFAULT '{}'::text[], p_cover_url text DEFAULT NULL::text, p_pages integer DEFAULT NULL::integer, p_source text DEFAULT 'bnf'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  if not private.is_staff() then
    raise exception 'forbidden: réservé aux administrateurs et modérateurs' using errcode = '42501';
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
$function$
;
