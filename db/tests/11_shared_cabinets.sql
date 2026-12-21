-- Test des meubles partagés (migration 20261221160000, 0.16.0).
-- Comptes : a@ et b@ (confirmés) @test.invalid, plus d@ (confirmé, créé ici), ami de B seulement.
-- A partage un meuble avec B ; B y range un livre et prête celui de A ; D (ami de B) le voit et le demande ;
-- B arrête le partage. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_d text;
  lib_a uuid; lib_b uuid; room uuid; k1 uuid; k2 uuid; sh1 uuid; space uuid;
  bk1 uuid; bk2 uuid; cp_a uuid; cp_b uuid; fid uuid; req uuid; refused boolean; n int; rec record;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  insert into neon_auth."user" (email, name, "emailVerified") values ('d10@test.invalid', 'D', true) returning id::text into uid_d;
  begin
    set local role authenticated;

    -- B et D : bibliothèques personnelles ; D demande B en ami.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    lib_b := public.ensure_personal_library('Chez B');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    perform public.ensure_personal_library('Chez D');
    perform public.add_friend('b@test.invalid');

    -- A : un salon avec deux meubles, un livre ; A demande B en ami.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Chez A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon commun') returning id into room;
    k1 := public.create_cabinet(room, 'Billy', 2, 80);
    k2 := public.create_cabinet(room, 'Canapé', 1, 80);
    select id into sh1 from public.shelves where cabinet_id = k1 and sort_order = 1;
    insert into public.books (isbn, title) values ('9780000001018', 'Livre de A') returning id into bk1;
    insert into public.books (isbn, title) values ('9780000001025', 'Livre de B') returning id into bk2;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, bk1, sh1, 0) returning id into cp_a;
    refused := false;
    begin perform public.share_cabinet(k1, uid_b::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas ami : partage refusé';
    perform public.add_friend('b@test.invalid');

    -- B accepte A et D.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    for fid in select friendship_id from public.my_friends() where state = 'incoming' loop
      perform public.answer_friend(fid, true);
    end loop;

    -- A partage le Billy avec B : lieu partagé créé, meuble et livre déplacés.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    space := public.share_cabinet(k1, uid_b::uuid);
    assert space is not null and space <> lib_a, 'lieu partagé créé';
    assert private.library_of_cabinet(k1) = space, 'le meuble est dans le lieu partagé';
    assert (select library_id from public.copies where id = cp_a) = space, 'son livre aussi';
    assert (select shelf_id from public.copies where id = cp_a) = sh1, 'à la même place';
    assert (select shared_from from public.cabinets where id = k1) = lib_a, 'origine notée';
    assert (select r.name from public.rooms r join public.cabinets k on k.room_id = r.id where k.id = k1) = 'Salon commun', 'même nom de pièce';
    select * into rec from public.my_libraries() where id = space;
    assert rec.shared_space and rec.role = 'owner' and rec.shared_with = 'B' and not rec.is_personal, 'A : lieu partagé avec B';
    assert (select is_personal from public.my_libraries() where id = lib_a), 'la bibliothèque personnelle reste la même';
    -- Deuxième meuble : même lieu.
    assert public.share_cabinet(k2, uid_b::uuid) = space, 'même lieu pour le deuxième meuble';
    -- Déplacement direct toujours interdit.
    refused := false;
    begin update public.cabinets set room_id = room where id = k1; exception when insufficient_privilege then refused := true; end;
    assert refused, 'changer de librairie à la main reste interdit';

    -- B : notifié, voit le lieu, range un livre, prête celui de A.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_notifications() where kind = 'shared_with_you';
    assert n = 2, 'B : prévenu des deux partages';
    select * into rec from public.my_libraries() where id = space;
    assert rec.shared_space and rec.role = 'member' and rec.shared_with = 'A', 'B : lieu partagé avec A';
    assert (select is_personal from public.my_libraries() where id = lib_b), 'B garde sa bibliothèque personnelle';
    insert into public.copies (library_id, book_id, shelf_id, position) values (space, bk2, sh1, 1) returning id into cp_b;
    perform public.lend_copy(cp_a, null, 'Paul');

    -- A : prévenue que B a prêté son livre.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    select * into rec from public.my_notifications() where kind = 'lent_your_book';
    assert rec.message = 'Paul', 'A : B a prêté son livre à Paul';
    perform public.return_loan((select loan_id from public.library_loans(space) where copy_id = cp_a));

    -- D (ami de B, pas de A) : voit le meuble partagé et ses livres ; sa demande va à B.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_d, 'role', 'authenticated')::text, true);
    select count(*) into n from public.friend_shelves(uid_b::uuid) where cabinet_id = k1;
    assert n = 2, 'D voit les étagères du meuble partagé chez B';
    select count(*) into n from public.friend_books(uid_b::uuid) where copy_id in (cp_a, cp_b);
    assert n = 2, 'D voit les deux livres';
    refused := false;
    begin perform * from public.friend_books(uid_a::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'D ne voit pas la bibliothèque de A';
    req := public.request_loan(cp_a, null);
    assert (select other from public.my_loan_requests() where request_id = req) = uid_b::uuid, 'demande adressée à B (ami de D)';
    refused := false;
    begin perform public.unshare_cabinet(k1); exception when no_data_found then refused := true; end;
    assert refused, 'D ne peut pas arrêter le partage';

    -- B arrête le partage du Billy : il revient chez A ; le livre de B repart chez B, à ranger.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert public.unshare_cabinet(k1) = lib_a, 'retour chez A';
    assert (select library_id from public.copies where id = cp_b) = lib_b and (select shelf_id from public.copies where id = cp_b) is null, 'le livre de B est chez B, à ranger';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert private.library_of_cabinet(k1) = lib_a, 'le Billy est chez A';
    assert (select library_id from public.copies where id = cp_a) = lib_a and (select shelf_id from public.copies where id = cp_a) = sh1, 'le livre de A reste à sa place';
    assert exists (select 1 from public.my_libraries() where id = space), 'le lieu existe encore (Canapé)';
    refused := false;
    begin perform public.unshare_cabinet(k1); exception when no_data_found then refused := true; end;
    assert refused, 'meuble non partagé : rien à arrêter';
    -- Dernier meuble : le lieu partagé disparaît.
    assert public.unshare_cabinet(k2) = lib_a, 'Canapé revient chez A';
    assert not exists (select 1 from public.my_libraries() where id = space), 'lieu partagé supprimé';
    assert private.library_of_cabinet(k2) = lib_a, 'Canapé chez A';

    -- Partage d'une pièce entière : une seule notification.
    space := public.share_room(room, uid_b::uuid);
    select count(*) into n from public.cabinets k join public.rooms r on r.id = k.room_id where r.library_id = space;
    assert n = 2, 'les deux meubles de la pièce sont partagés';

    raise exception 'rollback_ok';
  exception when raise_exception then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  delete from neon_auth."user" where id = uid_d::uuid;
  raise notice '11_shared_cabinets : OK';
end
$outer$;
