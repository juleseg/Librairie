-- 13. Notifications sur le téléphone (Web Push, 0.13.0)
-- Seulement sur le serveur (TrueNAS) : le service de comptes écoute « librairie_push » et envoie
-- chaque nouvelle notification aux téléphones abonnés. Sur Neon, la table reste vide (aucun envoi).
--   1. private.vapid             : la paire de clés VAPID du serveur (créée par le service au 1er démarrage) ;
--   2. public.push_subscriptions : un abonnement par appareil (adresse fournie par le navigateur) ;
--   3. push_public_key, save_push_subscription, delete_push_subscription ;
--   4. déclencheur sur public.notifications → pg_notify('librairie_push', id).

create table if not exists private.vapid (
  id          boolean primary key default true check (id),
  public_key  text not null,
  private_key text not null,
  created_at  timestamptz not null default now()
);
revoke all on private.vapid from public;

create table if not exists public.push_subscriptions (
  endpoint    text primary key check (char_length(endpoint) <= 1000 and endpoint ~ '^https://'),
  user_id     uuid not null references neon_auth."user" (id) on delete cascade,
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  lang        text not null default 'fr' check (lang in ('fr', 'en')),
  created_at  timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public, anonymous, authenticated;

-- Clé publique VAPID (null tant que le service ne l'a pas créée, ou sur Neon : pas de notifications).
create or replace function public.push_public_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select public_key from private.vapid where id;
$$;
revoke all on function public.push_public_key() from public, anonymous;
grant execute on function public.push_public_key() to authenticated;

-- Enregistrer l'abonnement de cet appareil (il passe au compte connecté s'il appartenait à un autre).
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_lang text default 'fr')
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
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'bad_input: abonnement invalide' using errcode = '23514';
  end if;
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, lang)
  values (p_endpoint, v_me, p_p256dh, p_auth, case when p_lang = 'en' then 'en' else 'fr' end)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, lang = excluded.lang;
end;
$$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anonymous;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- Couper les notifications sur cet appareil.
create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = private.current_user_id();
$$;
revoke all on function public.delete_push_subscription(text) from public, anonymous;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- Chaque nouvelle notification réveille le service d'envoi (s'il écoute ; sinon rien ne se passe).
create or replace function private.push_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.push_subscriptions s where s.user_id = new.user_id) then
    perform pg_notify('librairie_push', new.id::text);
  end if;
  return new;
end;
$$;
revoke all on function private.push_signal() from public;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function private.push_signal();
