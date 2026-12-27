-- Test des prêts hors de l'appli (migration 20261227220000, 0.25.0).
-- Comptes : a@ et b@ (confirmés) @test.invalid, plus d18@ (créé ici), ami de A sans partage.
-- A et B partagent un meuble ; D ne voit que « prêté ». Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_d text;
  lib_a uuid; room uuid; k1 uuid; sh1 uuid; space uuid; bk1 uuid; bk2 uuid; bk3 uuid; cp1 uuid; cp2 uuid; cp3 uuid;
  fid uuid; ln uuid; ln2 uuid; refused boolean; n int; rec record; v text;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  insert into neon_auth."user" (email, name, "emailVerified") values ('d18@test.invalid', 'D', true) returning id::text into uid_d;
  begin
    insert into private.admins (user_id) values (uid_a::uuid) on conflict do nothing;
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.ensure_personal_library('Chez B');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    perform public.ensure_personal_library('Chez D');

    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Chez A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon 18') returning id into room;
    k1 := public.create_cabinet(room, 'Billy', 1, 80);
    select id into sh1 from public.shelves where cabinet_id = k1;
    insert into public.books (isbn, title) values ('9780000001810', 'Prêté dehors') returning id into bk1;
    insert into public.books (isbn, title) values ('9780000001827', 'Partagé') returning id into bk2;
    insert into public.books (isbn, title) values ('9780000001834', 'De B') returning id into bk3;
    insert into public.copies (library_id, book_id) values (lib_a, bk1) returning id into cp1;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, bk2, sh1, 0) returning id into cp2;
    perform public.add_friend('b@test.invalid');
    perform public.add_friend('d18@test.invalid');
    foreach v in array array[uid_b, uid_d] loop
      perform set_config('request.jwt.claims', json_build_object('sub', v, 'role', 'authenticated')::text, true);
      for fid in select friendship_id from public.my_friends() where state = 'incoming' loop
        perform public.answer_friend(fid, true);
      end loop;
    end loop;

    -- ===== A prête à un nom libre =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    foreach v in array array['', '   ', E'\t\n', U&'\00A0 \200B'] loop
      refused := false;
      begin perform public.lend_copy(cp1, null, v); exception when check_violation then refused := true; end;
      assert refused, 'nom vide ou fait d''espaces refusé';
    end loop;
    ln := public.lend_copy(cp1, null, '  Zoé  <b>d''Été</b> ', current_date - 2, ' Rendre en mars ');
    select * into rec from public.library_loans(lib_a) where copy_id = cp1;
    assert rec.borrower is null and rec.borrower_name = 'Zoé <b>d''Été</b>' and rec.note = 'Rendre en mars'
       and rec.lent_on = current_date - 2 and rec.can_manage, 'prêt hors appli, nom gardé tel quel';
    refused := false;
    begin perform public.lend_copy(cp1, null, 'Paul'); exception when unique_violation then refused := true; end;
    assert refused, 'pas de second prêt hors appli';
    refused := false;
    begin perform public.lend_copy(cp1, uid_d::uuid); exception when unique_violation then refused := true; end;
    assert refused, 'ni de prêt à un ami en même temps';
    refused := false;
    begin perform public.update_loan(ln, '  '); exception when check_violation then refused := true; end;
    assert refused, 'correction : nom vide refusé';
    perform public.update_loan(ln, 'Zoé Martin', '');
    select * into rec from public.library_loans(lib_a) where copy_id = cp1;
    assert rec.borrower_name = 'Zoé Martin' and rec.note is null, 'nom corrigé, note effacée';
    select * into rec from public.admin_stats();
    assert rec.open_loans >= 1, 'admin_stats compte ce prêt';
    select * into rec from public.admin_users() where email = 'a@test.invalid';
    assert rec.loans >= 1, 'admin_users aussi';

    -- ===== D, ami sans partage : « prêté », rien d'autre =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    select * into rec from public.friend_books(uid_a::uuid) where copy_id = cp1;
    assert rec.lent and to_jsonb(rec)::text not like '%Zoé%', 'D voit prêté, sans le nom';
    refused := false;
    begin perform * from public.library_loans(lib_a); exception when insufficient_privilege then refused := true; end;
    assert refused, 'D ne lit pas les prêts de A';
    refused := false;
    begin perform * from public.loans; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas d''accès direct à la table';
    refused := false;
    begin perform public.lend_copy(cp2, null, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'D ne crée pas de prêt';
    refused := false;
    begin perform public.update_loan(ln, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'D ne corrige pas';
    refused := false;
    begin perform public.return_loan(ln); exception when no_data_found then refused := true; end;
    assert refused, 'D ne clôt pas';
    select count(*) into n from public.my_loan_names();
    assert n = 0, 'les noms de A ne sont pas proposés à D';

    -- ===== A : rendu, puis prêté à nouveau =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.return_loan(ln);
    select count(*) into n from public.library_loans(lib_a) where copy_id = cp1;
    assert n = 0, 'rendu';
    refused := false;
    begin perform public.update_loan(ln, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'un prêt rendu ne se corrige plus';
    perform public.lend_copy(p_copy_id => cp1, p_friend => null, p_name => 'Paul', p_date => null);  -- ancien appel, 4 paramètres
    assert (select array_agg(name order by name) from public.my_loan_names()) @> array['Paul', 'Zoé Martin'], 'noms déjà saisis';

    -- ===== Meuble partagé avec B =====
    space := public.share_cabinet(k1, uid_b::uuid);
    ln := public.lend_copy(cp2, null, 'Mamie', null, 'privé');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select * into rec from public.library_loans(space) where copy_id = cp2;
    assert rec.loan_id = ln and rec.borrower_name is null and rec.note is null and not rec.can_manage, 'B : prêté, sans nom ni note';
    refused := false;
    begin perform public.return_loan(ln); exception when no_data_found then refused := true; end;
    assert refused, 'B ne clôt pas le prêt de A';
    refused := false;
    begin perform public.update_loan(ln, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'B ne corrige pas le prêt de A';
    insert into public.copies (library_id, book_id, shelf_id, position) values (space, bk3, sh1, 1) returning id into cp3;

    -- A prête le livre de B : B, à qui est le livre, voit le nom et peut le clore.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    ln2 := public.lend_copy(cp3, null, 'Tante Lise', null, 'n');
    perform public.update_loan(ln2, 'Tante Élise', 'n');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select * into rec from public.library_loans(space) where copy_id = cp3;
    assert rec.borrower_name = 'Tante Élise' and rec.can_manage, 'B voit le prêt de son livre';
    assert (select message from public.my_notifications() where kind = 'lent_your_book' and ref_id = ln2) = 'Tante Élise', 'notification corrigée';
    perform public.return_loan(ln2);

    -- Prêt entre amis dans le meuble partagé : inchangé (chacun voit le nom, chacun peut le clore).
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.return_loan(ln);
    ln := public.lend_copy(cp2, uid_d::uuid, null, null, 'ignorée');
    refused := false;
    begin perform public.update_loan(ln, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'un prêt à un ami ne se renomme pas';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select * into rec from public.library_loans(space) where copy_id = cp2;
    assert rec.borrower_name = 'D' and rec.note is null and rec.can_manage, 'prêt à un ami : comme avant';
    perform public.return_loan(ln);

    -- Exemplaire supprimé : son prêt part avec lui.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    delete from public.copies where id = cp1;
    reset role;
    assert not exists (select 1 from public.loans where copy_id = cp1), 'prêt supprimé avec l''exemplaire';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '18_loans_outside : OK';
end
$outer$;
