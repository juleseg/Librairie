-- Test des amis, prêts, demandes et notifications (migration 20261220100000, 0.11.0).
-- Comptes : a@ et b@ (confirmés), c@ (non confirmé) @test.invalid. A devient administrateur le temps du test.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text;
  lib_a uuid; room uuid; cab_vis uuid; cab_hid uuid; sh_vis uuid; sh_hid uuid;
  book1 uuid; book2 uuid; book3 uuid; cp1 uuid; cp2 uuid; cp3 uuid;
  fid uuid; loan uuid; req uuid; refused boolean; rec record; n int; res text;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';

  begin
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    -- ===== A : une bibliothèque, un meuble visible, un meuble caché, trois livres =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    lib_a := public.ensure_personal_library('Maison de A');
    insert into public.rooms (library_id, name) values (lib_a, 'Salon') returning id into room;
    cab_vis := public.create_cabinet(room, 'Billy', 2, 80);
    cab_hid := public.create_cabinet(room, 'Chambre', 1, 80);
    update public.cabinets set hidden_from_friends = true where id = cab_hid;
    select id into sh_vis from public.shelves where cabinet_id = cab_vis order by sort_order desc limit 1;
    select id into sh_hid from public.shelves where cabinet_id = cab_hid limit 1;
    insert into public.books (isbn, title) values ('9780000000011', 'Livre visible') returning id into book1;
    insert into public.books (isbn, title) values ('9780000000028', 'Livre caché') returning id into book2;
    insert into public.books (isbn, title) values ('9780000000035', 'Livre à ranger') returning id into book3;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, book1, sh_vis, 0) returning id into cp1;
    insert into public.copies (library_id, book_id, shelf_id, position) values (lib_a, book2, sh_hid, 0) returning id into cp2;
    insert into public.copies (library_id, book_id) values (lib_a, book3) returning id into cp3;

    -- Pas encore amis : rien de visible, prêt à B refusé.
    refused := false;
    begin perform * from public.friend_books(uid_b::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas ami : bibliothèque invisible';
    refused := false;
    begin perform public.lend_copy(cp1, uid_b::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas ami : prêt refusé';
    refused := false;
    begin perform public.add_friend('a@test.invalid'); exception when check_violation then refused := true; end;
    assert refused, 'pas soi-même';
    refused := false;
    begin perform * from public.friendships; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas d''accès direct aux tables';

    -- A demande B (compte existant) et une adresse sans compte.
    res := public.add_friend(' B@test.invalid ');
    assert res = 'sent', 'demande envoyée';
    assert public.add_friend('nouveau@test.invalid') = 'sent', 'même réponse sans compte';
    select count(*) into n from public.my_friends() where state = 'outgoing';
    assert n = 2, 'A : deux demandes en attente';

    -- ===== B : voit la demande (notification), l'accepte =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert public.unread_count() = 1, 'B : une notification';
    select * into rec from public.my_friends();
    assert rec.state = 'incoming' and rec.name = 'A', 'B : demande reçue de A';
    fid := rec.friendship_id;
    perform public.answer_friend(fid, true);
    assert public.unread_count() = 0, 'notification de demande retirée';
    select * into rec from public.my_friends();
    assert rec.state = 'friend' and rec.books = (select count(*) from public.friend_books(uid_a::uuid)), 'B voit A en ami, avec le nombre de livres visibles';

    -- Bibliothèque de A vue par B : meuble caché absent.
    select count(*) into n from public.friend_shelves(uid_a::uuid) where cabinet_id = cab_hid;
    assert n = 0, 'meuble caché absent';
    select count(*) into n from public.friend_shelves(uid_a::uuid) where cabinet_id = cab_vis;
    assert n = 2, 'deux étagères visibles';
    select count(*) into n from public.friend_books(uid_a::uuid) where copy_id in (cp1, cp2, cp3);
    assert n = 2, 'livre caché absent, livre à ranger visible';
    refused := false;
    begin perform public.request_loan(cp2); exception when no_data_found then refused := true; end;
    assert refused, 'pas de demande sur un livre caché';
    -- B ne peut ni prêter ni rendre les livres de A.
    refused := false;
    begin perform public.lend_copy(cp1, null, 'X'); exception when no_data_found then refused := true; end;
    assert refused, 'B ne prête pas le livre de A';

    -- B demande à emprunter le livre visible.
    req := public.request_loan(cp1, 'Je peux ?');
    refused := false;
    begin perform public.request_loan(cp1); exception when unique_violation then refused := true; end;
    assert refused, 'pas deux demandes';
    select * into rec from public.friend_books(uid_a::uuid) where copy_id = cp1;
    assert rec.asked and not rec.lent, 'demande visible chez B';

    -- ===== A : notification, accepte : le prêt est créé, la place est gardée =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_notifications() where kind in ('friend_accepted', 'borrow_request');
    assert n = 2, 'A : ami accepté + demande d''emprunt';
    select * into rec from public.my_loan_requests();
    assert rec.incoming and rec.other_name = 'B' and rec.message = 'Je peux ?', 'A voit la demande de B';
    loan := public.answer_loan_request(req, true);
    assert loan is not null, 'prêt créé';
    select * into rec from public.library_loans(lib_a) where copy_id = cp1;
    assert rec.copy_id = cp1 and rec.borrower = uid_b::uuid and rec.borrower_name = 'B' and rec.lent_on = current_date, 'prêt en cours';
    assert (select shelf_id from public.copies where id = cp1) = sh_vis, 'l''exemplaire garde son étagère';
    refused := false;
    begin perform public.lend_copy(cp1, null, 'Paul'); exception when unique_violation then refused := true; end;
    assert refused, 'déjà prêté';
    -- Prêt à une personne sans compte.
    perform public.lend_copy(cp3, null, 'Mamie', current_date - 3);
    refused := false;
    begin perform public.ask_return((select loan_id from public.library_loans(lib_a) where copy_id = cp3)); exception when check_violation then refused := true; end;
    assert refused, 'pas de demande de retour sans compte';
    -- Demande de retour à B (une par jour).
    perform public.ask_return(loan, 'Tu me le rends ?');
    refused := false;
    begin perform public.ask_return(loan); exception when unique_violation then refused := true; end;
    assert refused, 'une demande de retour par jour';
    perform public.mark_notifications_read();
    assert public.unread_count() = 0, 'tout lu';

    -- ===== B : emprunté, demande de retour reçue =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select * into rec from public.my_borrowed();
    assert rec.title = 'Livre visible' and rec.lender_name = 'A', 'B voit le livre emprunté';
    select count(*) into n from public.my_notifications() where kind in ('borrow_accepted', 'return_request');
    assert n = 2, 'B : demande acceptée + demande de retour';
    select * into rec from public.friend_books(uid_a::uuid) where copy_id = cp1;
    assert rec.lent and not rec.asked, 'prêté, demande close';
    refused := false;
    begin perform public.return_loan(loan); exception when no_data_found then refused := true; end;
    assert refused, 'seul le propriétaire marque rendu';

    -- ===== A : rendu =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.return_loan(loan);
    select count(*) into n from public.library_loans(lib_a) where copy_id in (cp1, cp3);
    assert n = 1, 'reste le prêt à Mamie';

    -- B refuse puis C (non confirmé) : rien.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_borrowed();
    assert n = 0, 'plus rien d''emprunté';
    req := public.request_loan(cp1);
    perform public.answer_loan_request(req, false);   -- B annule sa propre demande
    select count(*) into n from public.my_loan_requests();
    assert n = 0, 'demande annulée';

    perform set_config('request.jwt.claims', json_build_object('sub', uid_c, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_friends();
    assert n = 0, 'C : aucun ami';
    refused := false;
    begin perform * from public.friend_shelves(uid_a::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'C ne voit rien';

    -- « Lu » : privé, par compte.
    perform public.set_read(book1, true);
    perform public.set_read(book1, true);
    select count(*) into n from public.my_reads();
    assert n = 1, 'C : un livre lu';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_reads();
    assert n = 0, 'B : rien';

    -- Administration : réservé à A.
    refused := false;
    begin perform * from public.admin_users(); exception when insufficient_privilege then refused := true; end;
    assert refused, 'B n''est pas administrateur';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    select * into rec from public.admin_users() where email = 'a@test.invalid';
    assert rec.is_admin and rec.books >= 3 and rec.friends = 1 and rec.loans >= 1, 'chiffres de A';
    select * into rec from public.admin_stats();
    assert rec.friendships >= 1 and rec.open_loans >= 1, 'statistiques';
    n := public.admin_announce('Nouvelle version !');
    assert n >= 3, 'annonce à tous';
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.my_notifications() where kind = 'announcement' and message = 'Nouvelle version !';
    assert n = 1, 'B reçoit l''annonce';

    -- Retirer l'ami : la bibliothèque n'est plus visible.
    perform public.remove_friend(fid);
    refused := false;
    begin perform * from public.friend_books(uid_a::uuid); exception when insufficient_privilege then refused := true; end;
    assert refused, 'plus amis : plus rien de visible';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '06_friends_loans : OK';
end
$outer$;
