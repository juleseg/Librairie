-- Test des amis communs avec le dashboard nuagepean (migration 20261228100000, 0.26.0).
-- Création, demande en attente acceptée, retrait dans la Librairie qui ne revient pas, retrait du dashboard (partages
-- compris), comptes pas encore reliés, liste envoyée, fonctions fermées à l'API. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  ua uuid; ub uuid; ud uuid; ue uuid;
  lib_a uuid; room uuid; k1 uuid; s1 uuid; bk uuid; cp uuid;
  fid uuid; r record; refused boolean; n int; fn text;
  t1 constant text := '2026-12-20T10:00:00.123Z';
  t2 constant text := '2026-12-21T10:00:00.456Z';
begin
  perform auth.user_id();
  select id into ua from neon_auth."user" where email = 'a@test.invalid';
  select id into ub from neon_auth."user" where email = 'b@test.invalid';
  insert into neon_auth."user" (email, name, "emailVerified") values ('d19@test.invalid', 'D', true) returning id into ud;
  insert into neon_auth."user" (email, name, "emailVerified") values ('e19@test.invalid', 'E', true) returning id into ue;
  delete from public.friendships;
  begin
    insert into neon_auth.account ("accountId", "providerId", "userId") values
      ('sub-a', 'nuagepean', ua), ('sub-b', 'nuagepean', ub), ('sub-d', 'credential', ud);

    -- Première fois : amis tout de suite, une seule fois, sans demande ni notification.
    select * into r from private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-b', 'b', 'sub-a', 'depuis', t1)), '[]');
    assert r.created = 1 and r.removed = 0 and private.are_friends(ua, ub), 'amis créés';
    select * into r from private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-b', 'depuis', t1)), '[]');
    assert r.created = 0 and (select count(*) from public.friendships) = 1, 'même entrée, ordre inversé : rien';
    assert (select accepted_at from public.friendships) = t1::timestamptz, 'date du dashboard';

    -- La liste ne contient que les comptes reliés à nuagepean.
    perform private.befriend(ua, ud);
    assert (select count(*) from private.nuage_pairs()) = 1 and (select a || b from private.nuage_pairs()) = 'sub-asub-b', 'liste envoyée';

    -- Retiré dans la Librairie : la même entrée ne le recrée jamais.
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', ua, 'role', 'authenticated')::text, true);
    select friendship_id into fid from public.my_friends() where user_id = ub;
    perform public.remove_friend(fid);
    reset role;
    perform private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-b', 'depuis', t1)), '[]');
    assert not private.are_friends(ua, ub), 'ami retiré ici : ne revient pas';

    -- Nouvelle amitié dans le dashboard (autre « depuis ») : une demande en attente est acceptée, sans doublon.
    set local role authenticated;
    perform public.add_friend('b@test.invalid');
    reset role;
    perform private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-b', 'depuis', t2)), '[]');
    assert private.are_friends(ua, ub), 'demande en attente acceptée';
    assert (select count(*) from public.friendships where ub in (requester, addressee)) = 1, 'pas de doublon';
    assert not exists (select 1 from public.notifications where user_id = ub and kind = 'friend_request'), 'demande plus à traiter';

    -- Partage d'un meuble avec B, qui y range un livre.
    set local role authenticated;
    lib_a := public.ensure_personal_library('Chez A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon 19') returning id into room;
    k1 := public.create_cabinet(room, 'Billy 19', 1, 80);
    select id into s1 from public.shelves where cabinet_id = k1;
    perform public.share_with(ub, k1);
    perform set_config('request.jwt.claims', json_build_object('sub', ub, 'role', 'authenticated')::text, true);
    perform public.ensure_personal_library('Chez B');
    insert into public.books (isbn, title) values ('9780000019013', 'Livre de B') returning id into bk;
    insert into public.copies (library_id, book_id, shelf_id, position) values (private.library_of_cabinet(k1), bk, s1, 0) returning id into cp;
    reset role;

    -- Retrait plus ancien que l'amitié : sans effet. Plus récent : amitié et partages défaits, livre rendu.
    perform private.nuage_sync('[]', jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-b', 'le', t1)));
    assert private.are_friends(ua, ub), 'retrait plus ancien ignoré';
    select * into r from private.nuage_sync('[]', jsonb_build_array(jsonb_build_object('a', 'sub-b', 'b', 'sub-a', 'le', '2026-12-22T10:00:00Z')));
    assert r.removed = 1 and not private.are_friends(ua, ub), 'retiré dans le dashboard';
    assert not ub = any (private.member_ids(private.library_of_cabinet(k1))), 'partage arrêté';
    assert (select library_id = private.personal_library(ub) and shelf_id is null from public.copies where id = cp), 'livre de B rendu';

    -- Amis de nouveau dans la Librairie après ce retrait : le retrait passé ne les sépare pas.
    perform private.befriend(ua, ub);
    perform private.nuage_sync('[]', jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-b', 'le', '2026-12-22T10:00:00Z')));
    assert private.are_friends(ua, ub), 'amitié plus récente gardée';

    -- Compte pas encore relié : ignoré, puis repris à sa première connexion nuagepean.
    perform private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-e', 'depuis', t1)), '[]');
    assert not private.are_friends(ua, ue), 'pas relié : ignoré';
    insert into neon_auth.account ("accountId", "providerId", "userId") values ('sub-e', 'nuagepean', ue);
    perform private.nuage_sync(jsonb_build_array(jsonb_build_object('a', 'sub-a', 'b', 'sub-e', 'depuis', t1)), '[]');
    assert private.are_friends(ua, ue), 'relié : repris';

    -- Rien d'ouvert à l'API.
    foreach fn in array array['private.nuage_sync(jsonb,jsonb)', 'private.nuage_pairs()', 'private.nuage_user(text)'] loop
      assert not has_function_privilege('authenticated', fn, 'execute') and not has_function_privilege('anonymous', fn, 'execute'), fn || ' fermée';
    end loop;
    assert not has_table_privilege('authenticated', 'private.nuage_friends', 'select'), 'table fermée';

    raise exception 'rollback_test';
  exception when raise_exception then
    if sqlerrm <> 'rollback_test' then raise; end if;
  end;
  delete from neon_auth."user" where id in (ud, ue);
  raise notice '19_nuage_friends : OK';
end;
$outer$;
