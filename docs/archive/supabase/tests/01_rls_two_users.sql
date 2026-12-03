-- Test RLS avec deux utilisateurs fictifs (A et B) + un troisième non confirmé (C).
-- Chaque bloc « en tant que X » simule un appel API : rôle authenticated + JWT avec sub = X.
-- Toute assertion qui échoue arrête le script (ON_ERROR_STOP).

\set ON_ERROR_STOP 1

-- Inscriptions (simulent Supabase Auth)
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'a@test.invalid', now(), '{"library_name":"Bibliothèque de A"}'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'b@test.invalid', now(), '{}'),
  ('cccccccc-0000-0000-0000-000000000003', 'c@test.invalid', null,  '{}');

-- ===== Utilisateur A =====
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
do $$
declare lib uuid; r uuid; c uuid; s1 uuid; s2 uuid; b uuid; nl uuid;
begin
  assert (select count(*) from public.libraries) = 1, 'A doit voir 1 librairie';
  select id into lib from public.libraries;
  assert (select name from public.libraries) = 'Bibliothèque de A', 'nom issu des métadonnées';
  assert (select role from public.library_members where library_id = lib) = 'owner', 'A owner';

  insert into public.rooms (library_id, name) values (lib, 'Salon') returning id into r;
  insert into public.rooms (library_id, name) values (lib, 'Bureau');
  assert (select sort_order from public.rooms where name = 'Bureau') = 2, 'sort_order auto';
  insert into public.cabinets (room_id, name) values (r, 'Billy') returning id into c;
  insert into public.shelves (cabinet_id, name, width_cm) values (c, 'Haut', 80) returning id into s1;
  insert into public.shelves (cabinet_id, name, width_cm) values (c, 'Bas', 80) returning id into s2;
  assert (select sort_order from public.shelves where id = s2) = 2, 'sort_order étagère';
  update public.shelves set sort_order = 0 where id = s2;  -- réordonnable

  insert into public.books (isbn, title, authors, pages, source)
    values ('9782070360024', 'L''Étranger', '{"Albert Camus"}', 186, 'openlibrary') returning id into b;
  insert into public.copies (library_id, book_id, shelf_id, position) values (lib, b, s1, 1);
  insert into public.copies (library_id, book_id, thickness_cm) values (lib, b, 1.2);  -- sans emplacement (Q-05)
  assert (select count(*) from public.copies where shelf_id is null) = 1, 'copie sans emplacement';
  assert (select count(*) from public.copies where added_by = 'aaaaaaaa-0000-0000-0000-000000000001') = 2, 'added_by auto';

  -- Création d'une 2e librairie avec RETURNING (comme l'API)
  insert into public.libraries (name) values ('Maison de campagne') returning id into nl;
  assert nl is not null, 'RETURNING sur nouvelle librairie';
end $$;
commit;

-- ===== Utilisateur B : isolation =====
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
do $$
declare
  a_lib uuid := (select library_id from public.library_members limit 0);
  n int;
  my_lib uuid;
begin
  assert (select count(*) from public.libraries) = 1, 'B ne voit que sa librairie';
  assert (select name from public.libraries) = 'Ma librairie', 'nom par défaut';
  select id into my_lib from public.libraries;
  assert (select count(*) from public.library_members) = 1, 'B ne voit que son lien';
  assert (select count(*) from public.rooms) = 0, 'B ne voit aucune pièce de A';
  assert (select count(*) from public.cabinets) = 0, 'B ne voit aucune armoire de A';
  assert (select count(*) from public.shelves) = 0, 'B ne voit aucune étagère de A';
  assert (select count(*) from public.copies) = 0, 'B ne voit aucun exemplaire de A';
  assert (select count(*) from public.invitations) = 0, 'B ne voit aucune invitation';
  assert (select count(*) from public.books) = 1, 'B voit le catalogue commun';

  update public.rooms set name = 'piraté';  get diagnostics n = row_count;
  assert n = 0, 'B ne modifie rien chez A';
  delete from public.copies;                 get diagnostics n = row_count;
  assert n = 0, 'B ne supprime rien chez A';
  update public.libraries set name = 'x' where name <> 'Ma librairie'; get diagnostics n = row_count;
  assert n = 0, 'B ne renomme pas la librairie de A';
end $$;
commit;

-- B tente d'écrire dans la librairie de A (id connu par fuite) : refus attendu
\set a_lib `psql -h /tmp/pgtest -p 5499 -U postgres -d lib -tAc "select id from public.libraries where name = 'Bibliothèque de A'"`
\set a_shelf `psql -h /tmp/pgtest -p 5499 -U postgres -d lib -tAc "select id from public.shelves where name = 'Haut'"`
\set a_room `psql -h /tmp/pgtest -p 5499 -U postgres -d lib -tAc "select id from public.rooms where name = 'Salon'"`

begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select set_config('test.a_lib', :'a_lib', true), set_config('test.a_shelf', :'a_shelf', true), set_config('test.a_room', :'a_room', true);
do $$
declare my_lib uuid := (select id from public.libraries); b uuid := (select id from public.books);
begin
  begin
    insert into public.rooms (library_id, name) values (current_setting('test.a_lib')::uuid, 'intrus');
    raise exception 'ÉCHEC : B a créé une pièce chez A';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.cabinets (room_id, name) values (current_setting('test.a_room')::uuid, 'intrus');
    raise exception 'ÉCHEC : B a créé une armoire chez A';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.copies (library_id, book_id, shelf_id) values (my_lib, b, current_setting('test.a_shelf')::uuid);
    raise exception 'ÉCHEC : B a rangé un livre sur une étagère de A';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.library_members (library_id, user_id, role)
      values (current_setting('test.a_lib')::uuid, 'bbbbbbbb-0000-0000-0000-000000000002', 'owner');
    raise exception 'ÉCHEC : B s''est ajouté chez A';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.invitations (library_id, email) values (current_setting('test.a_lib')::uuid, 'b@test.invalid');
    raise exception 'ÉCHEC : B a invité chez A';
  exception when insufficient_privilege then null; end;

  begin
    update public.books set title = 'vandalisé';
    raise exception 'ÉCHEC : catalogue modifiable';
  exception when insufficient_privilege then null; end;

  begin
    delete from public.books;
    raise exception 'ÉCHEC : catalogue supprimable';
  exception when insufficient_privilege then null; end;

  begin
    update public.copies set added_by = 'bbbbbbbb-0000-0000-0000-000000000002';
    raise exception 'ÉCHEC : added_by modifiable';
  exception when insufficient_privilege then null; end;
end $$;
commit;

-- ===== Anonyme : aucun accès =====
begin;
set local role anon;
do $$
begin
  begin
    perform 1 from public.libraries;
    raise exception 'ÉCHEC : anon lit les librairies';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.books;
    raise exception 'ÉCHEC : anon lit le catalogue';
  exception when insufficient_privilege then null; end;
  begin
    perform public.accept_invitation(gen_random_uuid());
    raise exception 'ÉCHEC : anon appelle accept_invitation';
  exception when insufficient_privilege then null; end;
end $$;
commit;

-- ===== Invitation A -> B (et tentative de C) =====
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
insert into public.invitations (library_id, email) values (:'a_lib', 'b@test.invalid');
insert into public.invitations (library_id, email) values (:'a_lib', 'c@test.invalid');
commit;

\set tok_b `psql -h /tmp/pgtest -p 5499 -U postgres -d lib -tAc "select token from public.invitations where email = 'b@test.invalid'"`
\set tok_c `psql -h /tmp/pgtest -p 5499 -U postgres -d lib -tAc "select token from public.invitations where email = 'c@test.invalid'"`

-- C (adresse non confirmée) ne voit rien et ne peut pas accepter, ni l'invitation de B
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}', true);
select set_config('test.tok_b', :'tok_b', true), set_config('test.tok_c', :'tok_c', true);
do $$
begin
  assert (select count(*) from public.invitations) = 0, 'C non confirmé ne voit pas son invitation';
  begin
    perform public.accept_invitation(current_setting('test.tok_c')::uuid);
    raise exception 'ÉCHEC : C non confirmé a accepté';
  exception when insufficient_privilege then null; end;
end $$;
commit;

-- B voit son invitation, ne peut pas utiliser celle de C, accepte la sienne
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}', true);
select set_config('test.tok_b', :'tok_b', true), set_config('test.tok_c', :'tok_c', true);
do $$
declare n int;
begin
  assert (select count(*) from public.invitations) = 1, 'B voit uniquement son invitation';
  begin
    perform public.accept_invitation(current_setting('test.tok_c')::uuid);
    raise exception 'ÉCHEC : B a utilisé le jeton de C';
  exception when insufficient_privilege then null; end;

  perform public.accept_invitation(current_setting('test.tok_b')::uuid);
  assert (select count(*) from public.libraries) = 2, 'B voit maintenant 2 librairies';
  assert (select count(*) from public.rooms) = 2, 'B voit les pièces de A';
  assert (select count(*) from public.copies) = 2, 'B voit les exemplaires de A';

  -- Membre : peut ranger, ne peut pas renommer la librairie ni inviter
  update public.copies set position = 5 where shelf_id is not null; get diagnostics n = row_count;
  assert n = 1, 'membre peut déplacer un exemplaire';
  update public.libraries set name = 'x' where name = 'Bibliothèque de A'; get diagnostics n = row_count;
  assert n = 0, 'membre ne renomme pas';
  begin
    insert into public.invitations (library_id, email)
      select id, 'z@test.invalid' from public.libraries where name = 'Bibliothèque de A';
    raise exception 'ÉCHEC : un membre a invité';
  exception when insufficient_privilege then null; end;

  -- Réutilisation du jeton refusée
  begin
    perform public.accept_invitation(current_setting('test.tok_b')::uuid);
    raise exception 'ÉCHEC : jeton réutilisé';
  exception when insufficient_privilege then null; end;

  -- B quitte la librairie de A
  delete from public.library_members
    where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'
      and library_id = (select id from public.libraries where name = 'Bibliothèque de A');
  assert (select count(*) from public.libraries) = 1, 'B a quitté la librairie de A';
  assert (select count(*) from public.rooms) = 0, 'B ne voit plus les pièces de A';
end $$;
commit;

-- Une armoire ne change pas de librairie
begin;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}', true);
do $$
declare other_room uuid;
begin
  insert into public.rooms (library_id, name)
    select id, 'Grenier' from public.libraries where name = 'Maison de campagne'
    returning id into other_room;
  begin
    update public.cabinets set room_id = other_room where name = 'Billy';
    raise exception 'ÉCHEC : armoire déplacée vers une autre librairie';
  exception when insufficient_privilege then null; end;
end $$;
commit;

\echo 'TOUS LES TESTS RLS SONT PASSÉS'
