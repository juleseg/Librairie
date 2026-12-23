-- Test de la numérotation des étagères (migration 20261203150000, étape 6).
-- Mêmes prérequis que 01_rls_two_users.sql : comptes a@test.invalid et b@test.invalid existants.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text;
  lib uuid; r uuid; c uuid; c2 uuid; bk uuid; bk2 uuid; sh uuid;
  n int; msg text; refused boolean; code text; ids uuid[];
begin
  perform auth.user_id();   -- charge l'extension JWT de la session (comme les tests 01 et 02)
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';

  begin   -- sous-transaction : tout est annulé par l'exception finale
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);

    lib := public.ensure_personal_library('Test étagères');
    insert into public.rooms (library_id, name) values (lib, 'Salon') returning id into r;
    insert into public.books (isbn, title, source) values ('9780000003012', 'Livre 1', 'manual') returning id into bk;
    insert into public.books (isbn, title, source) values ('9780000003029', 'Livre 2', 'manual') returning id into bk2;

    -- 1. Création : 4 étagères, largeur commune 70, numérotées 1 à 4, noms calculés par la base
    c := public.create_cabinet(r, '  Armoire A ', 4, 70);
    assert (select name from public.cabinets where id = c) = 'Armoire A', 'nom nettoyé';
    assert (select shelf_width_cm from public.cabinets where id = c) = 70, 'largeur commune enregistrée';
    assert (select array_agg(sort_order order by sort_order) from public.shelves where cabinet_id = c) = array[1,2,3,4], '1 à 4';
    assert (select array_agg(name order by sort_order) from public.shelves where cabinet_id = c)
           = array['Étagère 1','Étagère 2','Étagère 3','Étagère 4'], 'noms';
    assert (select bool_and(width_cm = 70) from public.shelves where cabinet_id = c), 'toutes à 70 cm';

    -- 2. Valeurs par défaut : 5 étagères de 80 cm
    c2 := public.create_cabinet(r, 'Armoire B');
    assert (select count(*) from public.shelves where cabinet_id = c2) = 5, '5 par défaut';
    assert (select bool_and(width_cm = 80) from public.shelves where cabinet_id = c2), '80 cm par défaut';

    -- 3. Bornes refusées par la base (23514) et rien n'est créé
    foreach code in array array['0|80|Armoire', '31|80|Armoire', '5|0|Armoire', '5|501|Armoire', '5|80|   '] loop
      refused := false;
      begin
        perform public.create_cabinet(r, split_part(code, '|', 3), split_part(code, '|', 1)::int, split_part(code, '|', 2)::numeric);
      exception when sqlstate '23514' then refused := true; end;
      assert refused, 'bornes refusées : ' || code;
    end loop;
    assert (select count(*) from public.cabinets where room_id = r) = 2, 'aucune armoire créée par les refus';
    assert public.create_cabinet(r, 'Armoire 1 étagère', 1, 1) is not null, 'limite basse acceptée';
    assert public.create_cabinet(r, 'Armoire 30 étagères', 30, 500) is not null, 'limite haute acceptée';

    -- 4. Ajout de 2 étagères : à la suite, avec la largeur commune
    perform public.set_shelf_count(c, 6);
    assert (select array_agg(sort_order order by sort_order) from public.shelves where cabinet_id = c) = array[1,2,3,4,5,6], '1 à 6';
    assert (select bool_and(width_cm = 70) from public.shelves where cabinet_id = c), 'nouvelles à 70 cm';

    -- 5. La largeur d'une étagère reste modifiable ; le nouvel ajout reprend la largeur commune
    update public.shelves set width_cm = 55 where cabinet_id = c and sort_order = 2;
    assert (select width_cm from public.shelves where cabinet_id = c and sort_order = 2) = 55, 'largeur modifiable';

    -- 6. Retrait d'une étagère vide : la dernière
    perform public.set_shelf_count(c, 5);
    assert (select max(sort_order) from public.shelves where cabinet_id = c) = 5, 'dernière retirée';
    assert (select count(*) from public.shelves where cabinet_id = c) = 5, '5 étagères';

    -- 7. Retrait refusé quand une étagère à retirer contient un livre : message avec le numéro
    select id into sh from public.shelves where cabinet_id = c and sort_order = 5;
    insert into public.copies (library_id, book_id, shelf_id) values (lib, bk, sh);
    refused := false;
    begin perform public.set_shelf_count(c, 3);
    exception when sqlstate '23503' then refused := true; msg := sqlerrm; end;
    assert refused, 'retrait refusé';
    assert msg = 'not_empty: shelves=5', 'message : ' || coalesce(msg, '');
    assert (select count(*) from public.shelves where cabinet_id = c) = 5, 'rien n''a été retiré';
    select id into sh from public.shelves where cabinet_id = c and sort_order = 4;
    insert into public.copies (library_id, book_id, shelf_id) values (lib, bk2, sh);
    begin perform public.set_shelf_count(c, 3);
    exception when sqlstate '23503' then msg := sqlerrm; end;
    assert msg = 'not_empty: shelves=4,5', 'message avec les deux numéros : ' || coalesce(msg, '');
    -- Retrait jusqu'à une étagère libre de livres : autorisé quand les étagères retirées sont vides
    perform public.set_shelf_count(c, 5);   -- aucun changement
    assert (select count(*) from public.shelves where cabinet_id = c) = 5, 'même nombre : rien ne change';

    -- 8. Suppression directe : seulement la dernière, seulement si vide
    refused := false;
    begin delete from public.shelves where cabinet_id = c and sort_order = 2;
    exception when sqlstate '23503' then refused := true; msg := sqlerrm; end;
    assert refused and msg like 'not_last:%', 'étagère du milieu : refusée';
    refused := false;
    begin delete from public.shelves where cabinet_id = c and sort_order = 5;
    exception when sqlstate '23503' then refused := true; msg := sqlerrm; end;
    assert refused and msg like 'not_empty:%', 'dernière avec livre : refusée';
    delete from public.copies where book_id = bk;
    delete from public.shelves where cabinet_id = c and sort_order = 5;
    get diagnostics n = row_count;
    assert n = 1, 'dernière vide : supprimée';
    assert (select max(sort_order) from public.shelves where cabinet_id = c) = 4, 'numérotation continue';

    -- 9. Insertion directe : numéro et nom toujours attribués par la base
    insert into public.shelves (cabinet_id, name, width_cm, sort_order) values (c, 'Mon nom', 60, 99) returning id into sh;
    assert (select sort_order from public.shelves where id = sh) = 5, 'numéro imposé : 5';
    assert (select name from public.shelves where id = sh) = 'Étagère 5', 'nom imposé';

    -- 10. Renommer ou renuméroter : le nom ne bouge pas, le numéro est protégé
    update public.shelves set name = 'Autre' where id = sh;
    assert (select name from public.shelves where id = sh) = 'Étagère 5', 'renommage ignoré';
    refused := false;
    begin update public.shelves set sort_order = 1 where id = sh;
    exception when sqlstate '42501' then refused := true; end;
    assert refused, 'changement de numéro refusé';
    refused := false;
    begin update public.shelves set cabinet_id = c2 where id = sh;
    exception when sqlstate '42501' then refused := true; end;
    assert refused, 'déplacement vers une autre armoire refusé';

    -- 11. Maximum 30 : par fonction et par insertion directe
    perform public.set_shelf_count(c, 30);
    assert (select count(*) from public.shelves where cabinet_id = c) = 30, '30 étagères';
    refused := false;
    begin insert into public.shelves (cabinet_id, width_cm) values (c, 80);
    exception when sqlstate '23514' then refused := true; msg := sqlerrm; end;
    assert refused and msg like 'max_shelves:%', '31e refusée';
    refused := false;
    begin perform public.set_shelf_count(c, 31);
    exception when sqlstate '23514' then refused := true; end;
    assert refused, '31 refusé par la fonction';
    perform public.set_shelf_count(c, 4);   -- retire 26 étagères vides, de la dernière à la 5e
    assert (select array_agg(sort_order order by sort_order) from public.shelves where cabinet_id = c) = array[1,2,3,4], 'retour à 4, continu';

    -- 12. Armoire : refusée si ses étagères contiennent des livres, sinon supprimée avec ses étagères vides
    refused := false;
    begin delete from public.cabinets where id = c;
    exception when sqlstate '23503' then refused := true; end;
    assert refused, 'armoire avec livre : refusée';
    delete from public.copies where book_id = bk2;
    delete from public.cabinets where id = c;
    assert not exists (select 1 from public.shelves where cabinet_id = c), 'armoire vide : étagères parties avec elle';

    -- 13. Un autre compte ne voit ni ne modifie mes armoires
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    refused := false;
    begin perform public.set_shelf_count(c2, 3);
    exception when sqlstate 'P0002' then refused := true; end;
    assert refused, 'autre compte : armoire introuvable';
    refused := false;
    begin perform public.create_cabinet(r, 'Intrus', 3, 80);
    exception when sqlstate 'P0002' then refused := true; end;
    assert refused, 'autre compte : pièce introuvable';
    assert (select count(*) from public.shelves where cabinet_id = c2) = 0, 'autre compte : étagères invisibles (RLS)';

    raise exception 'TEST_OK';
  exception when others then
    if sqlerrm <> 'TEST_OK' then raise; end if;
  end;
end
$outer$;

select 'OK : 03_shelves_numbering' as resultat;
