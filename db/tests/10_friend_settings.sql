-- Test des réglages des amis (migration 20261221140000, 0.15.0) : livres visibles, demandes acceptées.
-- Comptes : a@ et b@ (confirmés) @test.invalid. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; lib_a uuid; room uuid; cab uuid; sh uuid; book1 uuid; cp1 uuid;
  refused boolean; rec record; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  begin
    set local role authenticated;
    -- A : un meuble, un livre ; A et B amis.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Maison de A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon') returning id into room;
    cab := public.create_cabinet(room, 'Billy', 1, 80);
    select id into sh from public.shelves where cabinet_id = cab limit 1;
    insert into public.books (isbn, title) values ('9780000000097', 'Livre réglages') returning id into book1;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, book1, sh, 0) returning id into cp1;
    select * into rec from public.my_profile();
    assert rec.share_books and rec.allow_requests, 'réglages vrais par défaut';
    perform public.add_friend('b@test.invalid');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.answer_friend((select friendship_id from public.my_friends() where user_id = uid_a::uuid), true);
    select * into rec from public.my_friends() where user_id = uid_a::uuid;
    assert rec.asks_ok and rec.books >= 1, 'B voit les livres de A et peut demander';

    -- A refuse les demandes : B voit toujours les livres mais ne peut plus demander.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.set_friend_settings(null, false);
    select * into rec from public.my_profile();
    assert rec.share_books and not rec.allow_requests, 'seul allow_requests a changé';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert not (select asks_ok from public.my_friends() where user_id = uid_a::uuid), 'asks_ok faux';
    select count(*) into n from public.friend_books(uid_a::uuid) where copy_id = cp1;
    assert n = 1, 'livres toujours visibles';
    refused := false;
    begin perform public.request_loan(cp1); exception when insufficient_privilege then refused := true; end;
    assert refused, 'demande refusée';

    -- A cache tous ses livres : B ne voit plus rien.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.set_friend_settings(false, true);
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.friend_books(uid_a::uuid);
    assert n = 0, 'aucun livre visible';
    select count(*) into n from public.friend_shelves(uid_a::uuid);
    assert n = 0, 'aucun meuble visible';
    select * into rec from public.my_friends() where user_id = uid_a::uuid;
    assert rec.books = 0 and not rec.asks_ok, 'compteur à 0, pas de demande';
    refused := false;
    begin perform public.request_loan(cp1); exception when no_data_found then refused := true; end;
    assert refused, 'livre introuvable quand tout est caché';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '10_friend_settings : OK';
end
$outer$;
