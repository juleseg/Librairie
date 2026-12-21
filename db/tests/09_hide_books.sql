-- Test « cacher un livre à ses amis » (migration 20261221100000, 0.14.0).
-- Comptes : a@ et b@ (confirmés) @test.invalid. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; lib_a uuid; room uuid; cab uuid; sh uuid; fid uuid;
  book1 uuid; book2 uuid; cp1 uuid; cp2 uuid; refused boolean; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  begin
    set local role authenticated;

    -- A : un meuble visible avec deux livres, A et B amis.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Maison de A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon test 09') returning id into room;
    cab := public.create_cabinet(room, 'Billy', 1, 80);
    select id into sh from public.shelves where cabinet_id = cab;
    insert into public.books (isbn, title) values ('9780000000912', 'Livre montré') returning id into book1;
    insert into public.books (isbn, title) values ('9780000000929', 'Livre secret') returning id into book2;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, book1, sh, 0) returning id into cp1;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, book2, sh, 1) returning id into cp2;
    perform public.add_friend('b@test.invalid');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select friendship_id into fid from public.my_friends() where user_id = uid_a::uuid;
    perform public.answer_friend(fid, true);

    select count(*) into n from public.friend_books(uid_a::uuid) where copy_id in (cp1, cp2);
    assert n = 2, 'B voit les deux livres';

    -- A cache un livre (colonne modifiable par le propriétaire).
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    update public.copies set hidden_from_friends = true where id = cp2;
    assert (select hidden_from_friends from public.copies where id = cp2), 'livre caché enregistré';

    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.friend_books(uid_a::uuid) where copy_id in (cp1, cp2);
    assert n = 1, 'B ne voit plus le livre caché';
    assert not exists (select 1 from public.friend_books(uid_a::uuid) where copy_id = cp2), 'le bon livre est caché';
    select books into n from public.my_friends() where user_id = uid_a::uuid;
    assert n = (select count(*) from public.friend_books(uid_a::uuid)), 'le compte de livres ignore le livre caché';
    refused := false;
    begin perform public.request_loan(cp2, null); exception when no_data_found then refused := true; end;
    assert refused, 'emprunt d''un livre caché refusé';
    perform public.request_loan(cp1, null);

    -- B ne peut pas cacher un livre de A.
    update public.copies set hidden_from_friends = false where id = cp2;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert (select hidden_from_friends from public.copies where id = cp2), 'B n''a rien changé';

    raise notice '09_hide_books : OK';
    raise exception 'rollback_test';
  exception when raise_exception then
    if sqlerrm <> 'rollback_test' then raise; end if;
  end;
end;
$outer$;
