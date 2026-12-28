-- Amis communs avec le dashboard nuagepean (0.26.0, D-librairie-11, contrat contrats/amis.md du dépôt dashboard).
-- Le service de comptes lit les amitiés du dashboard et les applique ici ; ces fonctions ne sont pas ouvertes à l'API.
--   1. Une amitié du dashboard est créée une seule fois par « depuis » : retirée dans la Librairie, elle ne revient pas.
--   2. Une amitié retirée dans le dashboard est défaite ici comme avec remove_friend (partages compris).

-- Amitiés du dashboard déjà appliquées (a < b). Les lignes partent avec les comptes.
create table private.nuage_friends (
  a          uuid not null references neon_auth."user" (id) on delete cascade,
  b          uuid not null references neon_auth."user" (id) on delete cascade,
  depuis     timestamptz not null,
  applied_at timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index nuage_friends_b_idx on private.nuage_friends (b);
alter table private.nuage_friends enable row level security;
revoke all on private.nuage_friends from public, anonymous, authenticated;

-- Compte de la Librairie relié à un compte nuagepean (« sub »), ou null.
create or replace function private.nuage_user(p_sub text)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return (select c."userId" from neon_auth.account c
          where c."providerId" = 'nuagepean' and c."accountId" = p_sub
          order by c."createdAt" limit 1);
end;
$$;
revoke all on function private.nuage_user(text) from public;

-- p_amis : [{a, b, depuis}], p_retires : [{a, b, le}], tels que les donne GET /api/v1/amis.
-- Une paire dont un compte n'est pas encore relié est ignorée, sans être notée : elle sera reprise plus tard.
-- Une paire en erreur n'empêche pas les autres ; elle est reprise au passage suivant.
create or replace function private.nuage_sync(p_amis jsonb, p_retires jsonb)
returns table (created integer, removed integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_n integer;
begin
  created := 0;
  removed := 0;
  perform pg_advisory_xact_lock(hashtext('nuage_sync'));

  for v in
    select least(x.ua, x.ub) as a, greatest(x.ua, x.ub) as b, max(x.le) as le
    from (select private.nuage_user(r.a) as ua, private.nuage_user(r.b) as ub, r.le
          from jsonb_to_recordset(p_retires) as r(a text, b text, le timestamptz)) x
    where x.ua <> x.ub and x.le is not null
    group by 1, 2
  loop
    begin
      delete from public.friendships f
      where f.status = 'accepted' and coalesce(f.accepted_at, f.created_at) < v.le
        and ((f.requester = v.a and f.addressee = v.b) or (f.requester = v.b and f.addressee = v.a));
      get diagnostics v_n = row_count;
      if v_n > 0 then
        perform private.share_remove(v.a, v.b, null);
        perform private.share_remove(v.b, v.a, null);
        removed := removed + 1;
      end if;
    exception when others then
      raise warning 'nuage_sync, retrait : %', sqlerrm;
    end;
  end loop;

  for v in
    select x.a, x.b, x.depuis
    from (select least(y.ua, y.ub) as a, greatest(y.ua, y.ub) as b, max(y.depuis) as depuis
          from (select private.nuage_user(r.a) as ua, private.nuage_user(r.b) as ub, r.depuis
                from jsonb_to_recordset(p_amis) as r(a text, b text, depuis timestamptz)) y
          where y.ua <> y.ub and y.depuis is not null
          group by 1, 2) x
    where not exists (select 1 from private.nuage_friends n where n.a = x.a and n.b = x.b and n.depuis >= x.depuis)
  loop
    begin
      if not private.are_friends(v.a, v.b) then
        perform private.befriend(v.a, v.b);
        -- Date du dashboard, pas celle du passage : un retrait fait entre les deux reste plus récent que l'amitié.
        update public.friendships f set accepted_at = least(v.depuis, now())
        where f.status = 'accepted'
          and ((f.requester = v.a and f.addressee = v.b) or (f.requester = v.b and f.addressee = v.a));
        created := created + 1;
      end if;
      insert into private.nuage_friends (a, b, depuis) values (v.a, v.b, v.depuis)
      on conflict on constraint nuage_friends_pkey do update set depuis = excluded.depuis, applied_at = now();
    exception when others then
      raise warning 'nuage_sync, ajout : %', sqlerrm;
    end;
  end loop;
  return next;
end;
$$;
revoke all on function private.nuage_sync(jsonb, jsonb) from public;

-- Toutes les amitiés acceptées entre comptes reliés à nuagepean, à envoyer au dashboard.
create or replace function private.nuage_pairs()
returns table (a text, b text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return query
    select distinct least(ca."accountId", cb."accountId"), greatest(ca."accountId", cb."accountId")
    from public.friendships f
    join neon_auth.account ca on ca."userId" = f.requester and ca."providerId" = 'nuagepean'
    join neon_auth.account cb on cb."userId" = f.addressee and cb."providerId" = 'nuagepean'
    where f.status = 'accepted' and ca."accountId" <> cb."accountId";
end;
$$;
revoke all on function private.nuage_pairs() from public;
