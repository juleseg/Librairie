-- Test du partage simplifié (migration 20261227100000, 0.24.0).
-- A partage un meuble avec B puis un autre avec D (chacun ne voit que le sien), puis toute sa maison ; arrêts ;
-- liens d'invitation : usage unique, propre lien, expiration, lecture sans compte. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a uuid; uid_b uuid; uid_d uuid;
  lib_a uuid; lib_b uuid; room uuid; k1 uuid; k2 uuid; k3 uuid; s1 uuid; s2 uuid; s3 uuid;
  bk uuid[]; cp_a uuid; cp_b uuid; cp_b2 uuid; code text; code2 text; refused boolean; n int; rec record;
begin
  perform auth.user_id();
  select id into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id into uid_b from neon_auth."user" where email = 'b@test.invalid';
  insert into neon_auth."user" (email, name, "emailVerified") values ('d17@test.invalid', 'D', true) returning id into uid_d;
  begin
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    perform public.ensure_personal_library('Chez D');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    lib_b := public.ensure_personal_library('Chez B');

    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Chez A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon 17') returning id into room;
    k1 := public.create_cabinet(room, 'Billy', 1, 80);
    k2 := public.create_cabinet(room, 'Bureau', 1, 80);
    k3 := public.create_cabinet(room, 'Secret', 1, 80);
    select id into s1 from public.shelves where cabinet_id = k1;
    select id into s2 from public.shelves where cabinet_id = k2;
    select id into s3 from public.shelves where cabinet_id = k3;
    with x as (insert into public.books (isbn, title) values ('9780000017019', 'A1'), ('9780000017026', 'B1'), ('9780000017033', 'B2') returning id)
    select array_agg(id) into bk from x;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, bk[1], s1, 0) returning id into cp_a;
    refused := false;
    begin perform public.share_with(uid_b, k1); exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas ami : refusé';

    -- Lien vers le Billy : code court, visible sans compte, pas utilisable par moi.
    code := public.create_share_link('cabinet', k1);
    assert code ~ '^[A-Z2-9]{10}$', 'code de 10 caractères';
    assert (select state from public.share_link_info(code)) = 'own', 'mon lien';
    refused := false;
    begin perform public.accept_share_link(code); exception when check_violation then refused := true; end;
    assert refused, 'je n''accepte pas mon lien';
    refused := false;
    begin perform public.create_share_link('home', k1); exception when check_violation then refused := true; end;
    assert refused, 'portée incohérente refusée';
    refused := false;
    begin perform 1 from public.share_links; exception when insufficient_privilege then refused := true; end;
    assert refused, 'table des liens fermée';

    reset role; set local role anonymous;
    perform set_config('request.jwt.claims', '', true);
    select * into rec from public.share_link_info(lower(code));
    assert rec.state = 'pending' and rec.host_name = 'A' and rec.cabinet_name = 'Billy' and rec.books = 1 and jsonb_array_length(rec.covers) = 1, 'lien lisible sans compte';
    assert not exists (select 1 from public.share_link_info('ZZZZZZZZZZ')), 'code inconnu : rien';
    refused := false;
    begin perform public.accept_share_link(code); exception when insufficient_privilege then refused := true; end;
    assert refused, 'accepter demande un compte';
    reset role; set local role authenticated;

    -- B accepte : amis, Billy partagé, lui seul ; livre rangé.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert public.accept_share_link(code) = k1, 'accepté';
    assert public.accept_share_link(code) = k1, 'deuxième appui sans effet';
    assert (select state from public.share_link_info(code)) = 'done', 'déjà accepté par moi';
    assert exists (select 1 from public.my_friends() where user_id = uid_a and state = 'friend'), 'amis';
    assert private.library_of_cabinet(k1) in (select private.my_library_ids()), 'B voit le Billy';
    assert private.library_of_cabinet(k2) not in (select private.my_library_ids()), 'mais pas le Bureau';
    insert into public.copies (library_id, book_id, shelf_id, position) values (private.library_of_cabinet(k1), bk[2], s1, 1) returning id into cp_b;
    select * into rec from public.my_sharing() where cabinet_id = k1 and user_id = uid_b;
    assert rec.host = uid_a and rec.host_name = 'A' and not rec.whole_home, 'B : meuble de A';
    refused := false;
    begin perform public.share_with(uid_a, k1); exception when insufficient_privilege then refused := true; end;
    assert refused, 'un invité ne règle pas le partage';
    refused := false;
    begin perform public.create_share_link('cabinet', k1); exception when insufficient_privilege then refused := true; end;
    assert refused, 'un invité n''invite pas';
    refused := false;
    begin perform public.stop_sharing(uid_a, k1); exception when insufficient_privilege then refused := true; end;
    assert refused, 'un invité n''arrête pas le partage des autres';

    -- Usage unique.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    assert (select state from public.share_link_info(code)) = 'used' and (select books from public.share_link_info(code)) = 0, 'D : déjà utilisé, contenu masqué';
    refused := false;
    begin perform public.accept_share_link(code); exception when insufficient_privilege then refused := true; end;
    assert refused, 'usage unique';

    -- A prévenu ; il partage le Billy et le Bureau avec D : exactement.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    select * into rec from public.my_notifications() where kind = 'link_accepted';
    assert rec.actor_name = 'B' and rec.message = 'Billy', 'A prévenu';
    code := public.create_share_link('friend');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    perform public.add_friend('a@test.invalid');
    assert public.accept_share_link(code) is null, 'lien ami';
    select count(*) into n from public.my_friends() where user_id = uid_a and state = 'friend';
    assert n = 1, 'D ami de A (demande en attente acceptée, pas de doublon)';
    assert not exists (select 1 from public.my_sharing()), 'mais rien de partagé';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.share_with(uid_d, k2);
    assert (select sort_order from public.cabinets where id = k2) = 2, 'même place dans la maison';
    perform public.share_with(uid_b, k2);
    perform public.share_with(uid_b, k2);
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_notifications() where kind = 'shared_with_you';
    assert n = 1, 'D prévenu une fois';
    assert private.library_of_cabinet(k2) in (select private.my_library_ids()), 'D voit le Bureau';
    assert private.library_of_cabinet(k1) not in (select private.my_library_ids()), 'D ne voit pas le Billy';
    assert private.library_of_cabinet(k2) <> private.library_of_cabinet(k1), 'deux lieux';

    -- Toute la maison à B : le Billy (partagé avec B seul) rentre à la maison, le Bureau reste ouvert à D.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.share_with(uid_b);
    assert private.library_of_cabinet(k1) = lib_a, 'Billy de retour dans la maison';
    assert (select array_agg(user_id) from public.library_members where library_id = private.library_of_cabinet(k2)) @> array[uid_a, uid_b, uid_d], 'Bureau : A, B et D';
    assert (select shelf_id from public.copies where id = cp_b) = s1, 'le livre de B n''a pas bougé';
    refused := false;
    begin perform public.stop_sharing(uid_b, k2); exception when check_violation then refused := true; end;
    assert refused, 'maison partagée : pas d''arrêt meuble par meuble';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert lib_a in (select private.my_library_ids()), 'B voit la maison';
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, bk[3], s3, 0) returning id into cp_b2;
    assert (select is_personal from public.my_libraries() where id = lib_b), 'B garde sa maison';

    -- Arrêt de la maison : B ne voit plus rien, ses livres repartent chez lui, D garde le Bureau.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.stop_sharing(uid_b);
    assert (select array_agg(user_id) from public.library_members where library_id = private.library_of_cabinet(k2)) <@ array[uid_a, uid_d], 'Bureau : A et D';
    assert (select library_id from public.copies where id = cp_a) = lib_a and (select shelf_id from public.copies where id = cp_a) = s1, 'livre de A en place';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert not exists (select 1 from public.my_sharing()), 'B ne partage plus rien';
    select count(*) into n from public.copies where id in (cp_b, cp_b2) and library_id = lib_b and shelf_id is null;
    assert n = 2, 'les livres de B sont chez B, à ranger';

    -- D quitte le Bureau ; retirer un ami arrête les partages.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    perform public.leave_sharing(uid_a, k2);
    assert not exists (select 1 from public.my_sharing()), 'D parti';
    refused := false;
    begin perform public.leave_sharing(uid_a); exception when no_data_found then refused := true; end;
    assert refused, 'plus rien à quitter';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert private.library_of_cabinet(k2) = lib_a, 'Bureau de retour';
    select count(*) into n from public.libraries where shared_space and created_by = uid_a;
    assert n = 0, 'plus de lieu partagé vide';
    code := public.create_share_link('home');
    code2 := public.create_share_link('home');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    assert public.accept_share_link(code) is null, 'lien maison accepté';
    assert lib_a in (select private.my_library_ids()), 'lien maison : D voit la maison';
    perform public.remove_friend((select friendship_id from public.my_friends() where user_id = uid_a));
    assert lib_a not in (select private.my_library_ids()), 'ami retiré : partage arrêté';

    -- Expiration.
    reset role;
    update public.share_links s set created_at = now() - interval '8 days' where s.code = code2;
    set local role authenticated;
    assert (select state from public.share_link_info(code2)) = 'expired', 'expiré';
    refused := false;
    begin perform public.accept_share_link(code2); exception when insufficient_privilege then refused := true; end;
    assert refused, 'lien expiré refusé';

    raise exception 'rollback_ok';
  exception when raise_exception then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  delete from neon_auth."user" where id = uid_d;
  raise notice '17_simple_sharing : OK';
end
$outer$;
