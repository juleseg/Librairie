-- Trois fonctions d'admin pour le dashboard nuagepean (D-librairie-3, contrat contrats/librairie.md
-- du dépôt juleseg/dashboard). Appelées par le dashboard via /auth/admin-token puis PostgREST.
-- Serveur du NAS seulement : ne pas appliquer sur Neon.
--   1. admin_missing_reporters(p_isbn) : qui a signalé un ISBN introuvable ;
--   2. admin_announcements(p_limit)    : annonces envoyées (une ligne par envoi) ;
--   3. admin_set_admin(p_user, p_on)   : nommer ou retirer un administrateur.
-- Toutes vérifient public.am_i_admin() et lèvent 42501 sinon.

-- 1. Qui a signalé cet ISBN ------------------------------------------------------------------------
create or replace function public.admin_missing_reporters(p_isbn text)
returns table (user_id uuid, name text, email text, note text, reported_at timestamptz, resolved_at timestamptz)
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
    select r.user_id, u.name, u.email, r.note, r.created_at, r.resolved_at
    from public.missing_reports r
    join neon_auth."user" u on u.id = r.user_id
    where r.isbn = trim(p_isbn)
    order by r.created_at desc;
end;
$$;
revoke all on function public.admin_missing_reporters(text) from public, anonymous;
grant execute on function public.admin_missing_reporters(text) to authenticated;

-- 2. Annonces envoyées ------------------------------------------------------------------------------
-- admin_announce insère toutes les notifications d'un envoi dans la même instruction : elles ont le
-- même created_at, le même acteur et le même message. Un envoi = un groupe (message, acteur, instant).
-- recipients et read ne comptent que les comptes encore présents (un compte supprimé emporte sa ligne).
create or replace function public.admin_announcements(p_limit integer default 50)
returns table (sent_at timestamptz, message text, actor_name text, recipients integer, read integer)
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
    select n.created_at, n.message, max(a.name), count(*)::integer, count(n.read_at)::integer
    from public.notifications n
    left join neon_auth."user" a on a.id = n.actor
    where n.kind = 'announcement'
    group by n.created_at, n.message, n.actor
    order by n.created_at desc
    limit least(greatest(coalesce(p_limit, 50), 1), 500);
end;
$$;
revoke all on function public.admin_announcements(integer) from public, anonymous;
grant execute on function public.admin_announcements(integer) to authenticated;

-- 3. Nommer ou retirer un administrateur ---------------------------------------------------------
-- Renvoie true si quelque chose a changé. Refus (hint lu par le dashboard) : compte inconnu → 'gone',
-- retirer son propre compte → 'self', retirer le dernier administrateur → 'last_admin'.
create or replace function public.admin_set_admin(p_user uuid, p_on boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me uuid := private.current_user_id();
  v_n  integer;
begin
  if not public.am_i_admin() then
    raise exception 'forbidden: réservé aux administrateurs' using errcode = '42501';
  end if;
  if p_user is null or not exists (select 1 from neon_auth."user" u where u.id = p_user) then
    raise exception 'compte introuvable' using errcode = 'P0001', hint = 'gone';
  end if;
  if coalesce(p_on, false) then
    insert into private.admins (user_id) values (p_user) on conflict do nothing;
    get diagnostics v_n = row_count;
    return v_n > 0;
  end if;
  if not exists (select 1 from private.admins a where a.user_id = p_user) then
    return false;
  end if;
  if p_user = v_me then
    raise exception 'impossible de retirer son propre compte' using errcode = 'P0001', hint = 'self';
  end if;
  -- Verrou : deux retraits simultanés ne doivent pas laisser zéro administrateur.
  lock table private.admins in share row exclusive mode;
  if (select count(*) from private.admins) <= 1 then
    raise exception 'il doit rester au moins un administrateur' using errcode = 'P0001', hint = 'last_admin';
  end if;
  delete from private.admins a where a.user_id = p_user;
  return true;
end;
$$;
revoke all on function public.admin_set_admin(uuid, boolean) from public, anonymous;
grant execute on function public.admin_set_admin(uuid, boolean) to authenticated;
