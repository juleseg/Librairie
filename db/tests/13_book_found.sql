-- Test de admin_book_found (migration 20261221200000, A-librairie-1).
-- Prérequis : comptes a@test.invalid, b@test.invalid, c@test.invalid. A devient administrateur le temps du test.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text; lib_b uuid; lib_c uuid; refused boolean; n int; rec record; v_book uuid;
  jwt_b text; jwt_c text; jwt_a text;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';
  jwt_a := json_build_object('sub', uid_a, 'role', 'authenticated')::text;
  jwt_b := json_build_object('sub', uid_b, 'role', 'authenticated')::text;
  jwt_c := json_build_object('sub', uid_c, 'role', 'authenticated')::text;

  begin
    delete from private.admins;
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    -- B signale un ISBN sans rien saisir ; C l'a saisi à la main (fiche « manual ») et signalé.
    perform set_config('request.jwt.claims', jwt_b, true);
    lib_b := public.ensure_personal_library('Chez B');
    perform public.report_missing('9782353484966');
    refused := false;
    begin perform public.admin_book_found('9782353484966', 'Hirayasumi. 10', array['Keigo Shinzo'], null, null, 'bnf');
    exception when insufficient_privilege then refused := true; end;
    assert refused, 'B n''est pas admin';

    perform set_config('request.jwt.claims', jwt_c, true);
    lib_c := public.ensure_personal_library('Chez C');
    insert into public.books (isbn, title, source) values ('9782353484966', 'hirayasumi 10', 'manual') returning id into v_book;
    insert into public.copies (library_id, book_id) values (lib_c, v_book);
    perform public.report_missing('9782353484966', 'hirayasumi 10');

    -- A valide la fiche trouvée.
    perform set_config('request.jwt.claims', jwt_a, true);
    refused := false;
    begin perform public.admin_book_found('9782353484966', 'X', '{}', null, null, 'manual');
    exception when check_violation then refused := true; end;
    assert refused, 'source manual refusée';
    refused := false;
    begin perform public.admin_book_found('123', 'X', '{}', null, null, 'bnf');
    exception when check_violation then refused := true; end;
    assert refused, 'ISBN invalide refusé';

    n := public.admin_book_found('978-2-35348-496-6', 'Hirayasumi. 10', array['Keigo Shinzo', ' '],
                                 'https://catalogue.bnf.fr/couverture?x=1', 180, 'bnf');
    assert n = 1, format('placé chez B seulement (C l''avait déjà) : %s', n);
    reset role;
    select * into rec from public.books where isbn = '9782353484966';
    assert rec.id = v_book and rec.title = 'Hirayasumi. 10' and rec.authors = array['Keigo Shinzo']
       and rec.source = 'bnf' and rec.pages = 180 and rec.cover_url like 'https://%', 'fiche manuelle complétée';
    select count(*) into n from public.copies where book_id = v_book and library_id = lib_b and shelf_id is null
      and added_by = uid_b::uuid;
    assert n = 1, 'B : dans « À ranger »';
    select count(*) into n from public.copies where book_id = v_book and library_id = lib_c;
    assert n = 1, 'C : pas de doublon';
    select count(*) into n from public.missing_reports where isbn = '9782353484966' and resolved_at is null;
    assert n = 0, 'signalements traités';
    select count(*) into n from public.notifications where kind = 'book_found' and book_id = v_book;
    assert n = 2, 'B et C prévenus';
    set local role authenticated;

    -- Une seconde validation ne change rien (plus de signalement ouvert) ; une fiche de catalogue n'est pas écrasée.
    n := public.admin_book_found('9782353484966', 'Autre titre', '{}', null, null, 'googlebooks');
    assert n = 0, 'rien de plus';
    reset role;
    select title, source into rec from public.books where id = v_book;
    assert rec.title = 'Hirayasumi. 10' and rec.source = 'bnf', 'fiche de catalogue gardée';
    set local role authenticated;

    -- B voit la notification.
    perform set_config('request.jwt.claims', jwt_b, true);
    select count(*) into n from public.my_notifications() where kind = 'book_found';
    assert n = 1, 'B voit la notification';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '13_book_found : OK';
end
$outer$;
