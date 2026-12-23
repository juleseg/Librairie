-- Test de la base commune des livres (migration 20261223100000). A et B ont le même livre, C ne l'a pas.
-- Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text; jwt_a text; jwt_b text; jwt_c text; refused boolean; n int;
  lib_a uuid; lib_b uuid; bk uuid; old1 uuid; old2 uuid; r public.books; h jsonb;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';
  jwt_a := json_build_object('sub', uid_a, 'role', 'authenticated')::text;
  jwt_b := json_build_object('sub', uid_b, 'role', 'authenticated')::text;
  jwt_c := json_build_object('sub', uid_c, 'role', 'authenticated')::text;

  begin
    -- Deux fiches d'avant la règle, sans ISBN.
    alter table public.books drop constraint books_isbn_required;
    insert into public.books (title) values ('Ancien sans ISBN') returning id into old1;
    insert into public.books (title) values ('Doublon sans ISBN') returning id into old2;
    alter table public.books add constraint books_isbn_required check (isbn is not null) not valid;

    set local role authenticated;
    perform set_config('request.jwt.claims', jwt_a, true);
    lib_a := public.ensure_personal_library('Chez A');

    -- ISBN obligatoire pour une nouvelle fiche.
    refused := false;
    begin insert into public.books (title) values ('Sans ISBN'); exception when check_violation then refused := true; end;
    assert refused, 'fiche sans ISBN refusée';

    insert into public.books (isbn, title, authors, source) values ('9782818909775', 'Les Profs 1', '{Pica}', 'bnf') returning id into bk;
    insert into public.copies (library_id, book_id) values (lib_a, bk), (lib_a, old1), (lib_a, old2);
    perform public.set_read(old2, true);

    perform set_config('request.jwt.claims', jwt_b, true);
    lib_b := public.ensure_personal_library('Chez B');
    insert into public.copies (library_id, book_id) values (lib_b, bk);

    -- C n'a pas le livre : il ne touche à rien. Personne n'écrit directement dans la table.
    perform set_config('request.jwt.claims', jwt_c, true);
    perform public.ensure_personal_library('Chez C');
    refused := false;
    begin perform public.update_book(bk, '{"title":"piraté"}'); exception when insufficient_privilege then refused := true; end;
    assert refused, 'C ne corrige pas';
    refused := false;
    begin perform public.save_book_details(bk, 'X'); exception when insufficient_privilege then refused := true; end;
    assert refused, 'C ne remplit pas';

    perform set_config('request.jwt.claims', jwt_a, true);
    refused := false;
    begin update public.books set title = 'x' where id = bk; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas de modification directe';
    refused := false;
    begin perform 1 from private.book_edits; exception when insufficient_privilege then refused := true; end;
    assert refused, 'historique non lisible';

    -- Catalogue en panne (p_done = false) : ce qu'on a est gardé, on pourra compléter.
    r := public.save_book_details(bk, 'Bamboo', null, null, null, null, false);
    assert r.publisher = 'Bamboo' and r.details_at is null, 'réponse partielle';

    -- A corrige l'éditeur et le titre ; B voit la correction, les catalogues ne l'écrasent pas.
    r := public.update_book(bk, '{"title":" Les Profs, tome 1 ","publisher":"Bamboo édition","authors":["Pica"," Erroc ",""]}');
    assert r.title = 'Les Profs, tome 1' and r.authors = array['Pica','Erroc'], 'correction de A';
    perform set_config('request.jwt.claims', jwt_b, true);
    assert (select title from public.books where isbn = '9782818909775') = 'Les Profs, tome 1', 'B voit la correction';
    r := public.save_book_details(bk, 'BAMBOO', 2000, 'Humour', 'Un résumé.', 'bnf');
    assert r.publisher = 'Bamboo édition' and r.published_year = 2000 and r.summary = 'Un résumé.' and r.summary_source = 'bnf', 'champs vides remplis';
    assert r.details_at is not null, 'catalogues marqués comme interrogés';

    -- B vide la collection et réécrit le résumé : un second passage ne remet rien.
    r := public.update_book(bk, '{"collection":"","summary":"Mon résumé","pages":48,"published_year":null}');
    assert r.collection is null and r.summary_source = 'manual' and r.pages = 48 and r.published_year is null, 'correction de B';
    r := public.save_book_details(bk, 'Z', 1999, 'Humour', 'Autre', 'bnf');
    assert r.collection is null and r.summary = 'Mon résumé', 'jamais écrasé';

    -- Saisies refusées.
    refused := false;
    begin perform public.update_book(bk, '{"title":"  "}'); exception when check_violation then refused := true; end;
    assert refused, 'titre vide refusé';
    refused := false;
    begin perform public.update_book(bk, '{"pages":0}'); exception when check_violation then refused := true; end;
    assert refused, 'pages refusées';
    refused := false;
    begin perform public.update_book(bk, '{"isbn":"9782070368228"}'); exception when check_violation then refused := true; end;
    assert refused, 'ISBN non modifiable';

    -- Anciennes fiches sans ISBN : lisibles, l'ISBN est exigé à la première correction.
    perform set_config('request.jwt.claims', jwt_a, true);
    refused := false;
    begin perform public.update_book(old1, '{"title":"Y"}'); exception when check_violation then refused := true; end;
    assert refused, 'ISBN exigé';
    refused := false;
    begin perform public.update_book(old1, '{"isbn":"9782070368229"}'); exception when check_violation then refused := true; end;
    assert refused, 'clé de contrôle fausse';
    r := public.update_book(old1, '{"isbn":"9782070368228","title":"Complété"}');
    assert r.id = old1 and r.isbn = '9782070368228' and r.title = 'Complété', 'ISBN ajouté';
    -- ISBN déjà connu : fondu dans la fiche commune.
    r := public.update_book(old2, '{"isbn":"9782818909775"}');
    assert r.id = bk and r.title = 'Les Profs, tome 1', 'fiche commune renvoyée';
    select count(*) into n from public.copies where book_id = bk and library_id = lib_a;
    assert n = 2, 'exemplaire repris';
    assert exists (select 1 from public.my_reads() m where m.book_id = bk), '« Lu » repris';
    assert not exists (select 1 from public.books where id = old2), 'ancienne fiche supprimée';

    reset role;
    select changes into h from private.book_edits where book_id = bk and user_id = uid_a::uuid and changes ? 'title';
    assert h -> 'title' ->> 'old' = 'Les Profs 1', 'historique : ancien titre';

    raise notice '16_shared_book_base : OK';
    raise exception 'rollback' using errcode = 'P0002';
  exception when sqlstate 'P0002' then null;
  end;
end
$outer$;
