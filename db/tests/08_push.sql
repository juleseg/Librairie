-- Test des abonnements aux notifications sur le téléphone (migration 20261220180000, 0.13.0).
-- Comptes : a@ et b@ (confirmés) @test.invalid. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; refused boolean; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  insert into private.vapid (public_key, private_key) values ('PUB', 'PRIV') on conflict do nothing;
  begin
    set local role authenticated;

    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert public.push_public_key() is not null, 'clé publique lisible';
    perform public.save_push_subscription('https://push.example/1', 'k', 'x', 'en');
    perform public.save_push_subscription('https://push.example/1', 'k2', 'x2', 'zz');
    refused := false;
    begin perform public.save_push_subscription('http://x', 'k', 'x'); exception when check_violation then refused := true; end;
    assert refused, 'adresse non https refusée';
    refused := false;
    begin perform * from public.push_subscriptions; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas d''accès direct aux abonnements';

    -- B reprend le même appareil ; A ne peut plus l'effacer.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.save_push_subscription('https://push.example/1', 'k3', 'x3', 'fr');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.delete_push_subscription('https://push.example/1');
    reset role;
    select count(*) into n from public.push_subscriptions where endpoint = 'https://push.example/1' and user_id = uid_b::uuid and p256dh = 'k3';
    assert n = 1, 'abonnement passé à B, et A ne peut pas l''effacer';
    -- Le déclencheur ne gêne pas l'ajout d'une notification.
    insert into public.notifications (user_id, kind, message) values (uid_b::uuid, 'announcement', 'essai');
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.delete_push_subscription('https://push.example/1');
    reset role;
    assert not exists (select 1 from public.push_subscriptions where endpoint = 'https://push.example/1'), 'abonnement effacé par B';
    raise exception 'rollback_ok';
  exception when raise_exception then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '08_push : OK';
end
$outer$;
