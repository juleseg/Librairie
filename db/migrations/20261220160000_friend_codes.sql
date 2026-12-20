-- 12. Ajouter un ami par pseudo ou par code ami (0.12.0)
-- Demande de Jules (20/12/2026) : en plus de l'e-mail, ajouter un ami par un identifiant donné au profil
-- (code aléatoire) ou par un nom d'utilisateur (pseudo).
--   1. public.profiles : un code ami (8 caractères, créé à la demande) et un pseudo facultatif, uniques ;
--   2. friendships.addressee_email devient facultatif : une demande par pseudo ou code ne connaît pas l'e-mail
--      (et ne doit jamais le révéler) ;
--   3. add_friend accepte un e-mail, un pseudo (@facultatif) ou un code (tiret facultatif) ;
--   4. my_friends renvoie le pseudo ; l'e-mail n'est montré que pour une demande que j'ai faite par e-mail.

-- 1. Profils ----------------------------------------------------------------------------------------
create table if not exists public.profiles (
  user_id     uuid primary key references neon_auth."user" (id) on delete cascade,
  friend_code text not null unique check (friend_code ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$'),
  username    text unique check (username ~ '^[a-z0-9_.]{3,20}$'),
  created_at  timestamptz not null default now()
);
alter table public.profiles enable row level security;
revoke all on public.profiles from public, anonymous, authenticated;

-- Code ami aléatoire, sans caractères qui se confondent (0/O, 1/I/L).
create or replace function private.new_friend_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + floor(random() * 31)::int, 1), '')
  from generate_series(1, 8);
$$;
revoke all on function private.new_friend_code() from public;

-- Profil d'un compte, créé au premier besoin.
create or replace function private.ensure_profile(p_user uuid)
returns public.profiles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.profiles;
begin
  select * into v from public.profiles where user_id = p_user;
  if found then return v; end if;
  loop
    begin
      insert into public.profiles (user_id, friend_code) values (p_user, private.new_friend_code()) returning * into v;
      return v;
    exception when unique_violation then
      select * into v from public.profiles where user_id = p_user;   -- créé en parallèle
      if found then return v; end if;                                -- sinon : code déjà pris, on retire
    end;
  end loop;
end;
$$;
revoke all on function private.ensure_profile(uuid) from public;

create or replace function public.my_profile()
returns table (friend_code text, username text)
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
  return query select v.friend_code, v.username;
end;
$$;
revoke all on function public.my_profile() from public, anonymous;
grant execute on function public.my_profile() to authenticated;

-- Choisir (ou retirer, avec un texte vide) son pseudo : 3 à 20 caractères, lettres, chiffres, « _ » et « . ».
create or replace function public.set_username(p_username text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me   uuid := private.current_user_id();
  v_name text := nullif(lower(regexp_replace(trim(coalesce(p_username, '')), '^@', '')), '');
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;
  if v_name is not null and v_name !~ '^[a-z0-9_.]{3,20}$' then
    raise exception 'bad_username: 3 à 20 caractères : lettres, chiffres, _ ou .' using errcode = '23514';
  end if;
  perform private.ensure_profile(v_me);
  begin
    update public.profiles set username = v_name where user_id = v_me;
  exception when unique_violation then
    raise exception 'username_taken: ce pseudo est déjà pris' using errcode = '23505';
  end;
  return v_name;
end;
$$;
revoke all on function public.set_username(text) from public, anonymous;
grant execute on function public.set_username(text) to authenticated;

-- 2. Demandes sans e-mail ------------------------------------------------------------------------------
alter table public.friendships alter column addressee_email drop not null;
create unique index if not exists friendships_pair_user_uniq on public.friendships (requester, addressee) where addressee is not null;

-- 3. Ajouter par e-mail, pseudo ou code ------------------------------------------------------------------
-- E-mail : même réponse que le compte existe ou non (comme avant). Pseudo ou code : « user_not_found »
-- si personne ne l'a (un pseudo et un code sont faits pour être donnés).
create or replace function public.add_friend(p_email text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me    uuid := private.current_user_id();
  v_in    text := trim(coalesce(p_email, ''));
  v_email text;
  v_other uuid;
  v_f     public.friendships;
begin
  if v_me is null then
    raise exception 'forbidden: connexion requise' using errcode = '42501';
  end if;

  if position('@' in v_in) > 1 then
    -- E-mail
    v_email := lower(v_in);
    if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 254 then
      raise exception 'bad_email: adresse e-mail invalide' using errcode = '23514';
    end if;
    if v_email = (select lower(u.email) from neon_auth."user" u where u.id = v_me) then
      raise exception 'self_friend: c''est ton adresse' using errcode = '23514';
    end if;
    select u.id into v_other from neon_auth."user" u where lower(u.email) = v_email and u."emailVerified";
  else
    -- Pseudo (« @jules » ou « jules ») ou code ami (« K7M2-9QXA » ou « k7m29qxa »)
    select p.user_id into v_other from public.profiles p
    where p.username = lower(regexp_replace(v_in, '^@', ''))
       or p.friend_code = upper(regexp_replace(v_in, '[\s-]', '', 'g'));
    if v_other is null then
      raise exception 'user_not_found: aucun compte avec ce pseudo ou ce code' using errcode = 'P0002';
    end if;
    if v_other = v_me then
      raise exception 'self_friend: c''est ton propre profil' using errcode = '23514';
    end if;
  end if;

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
    -- Déjà demandé (par un autre moyen) : on relance la même demande.
    select * into v_f from public.friendships where requester = v_me and addressee = v_other for update;
    if found then
      update public.friendships set created_at = now() where id = v_f.id;
      delete from public.notifications where user_id = v_other and kind = 'friend_request' and ref_id = v_f.id;
      perform private.notify(v_other, 'friend_request', v_me, null, v_f.id);
      return 'sent';
    end if;
  end if;

  if v_email is not null then
    insert into public.friendships (requester, addressee, addressee_email)
    values (v_me, v_other, v_email)
    on conflict (requester, addressee_email) do update set created_at = now()
    returning * into v_f;
  else
    insert into public.friendships (requester, addressee) values (v_me, v_other) returning * into v_f;
  end if;
  if v_f.status = 'pending' and v_other is not null then
    delete from public.notifications where user_id = v_other and kind = 'friend_request' and ref_id = v_f.id;
    perform private.notify(v_other, 'friend_request', v_me, null, v_f.id);
  end if;
  return 'sent';
end;
$$;

-- 4. Liste des amis : pseudo, et e-mail seulement pour une demande que j'ai faite par e-mail.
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
             and not coalesce(k.hidden_from_friends, false)
         ) end
  from rows r
  order by (r.status = 'pending' and r.requester <> r.uid) desc, 3;
$$;
revoke all on function public.my_friends() from public, anonymous;
grant execute on function public.my_friends() to authenticated;
