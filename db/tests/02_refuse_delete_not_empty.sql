-- Test du refus de suppression d'un emplacement non vide (migration 20261203080000).
-- Mêmes prérequis que 01_rls_two_users.sql : comptes a@test.invalid et b@test.invalid existants.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (rollback).

\set ON_ERROR_STOP 1

select auth.user_id();
select id as uid_a from neon_auth."user" where email = 'a@test.invalid' \gset

begin;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :'uid_a', 'role', 'authenticated')::text, true);
do $$
declare lib uuid; r1 uuid; r2 uuid; c1 uuid; s1 uuid; s2 uuid; bk uuid; n int; refused boolean;
begin
  lib := public.ensure_personal_library('Test suppression');
  insert into public.rooms (library_id, name) values (lib, 'Salon') returning id into r1;
  insert into public.rooms (library_id, name) values (lib, 'Bureau') returning id into r2;
  insert into public.cabinets (room_id, name) values (r1, 'Armoire') returning id into c1;
  insert into public.shelves (cabinet_id, name, width_cm) values (c1, 'Haut', 80) returning id into s1;
  insert into public.shelves (cabinet_id, name, width_cm) values (c1, 'Bas', 80) returning id into s2;
  insert into public.books (isbn, title, source) values ('9780000002015', 'Livre test', 'manual') returning id into bk;
  insert into public.copies (library_id, book_id, shelf_id) values (lib, bk, s1);

  -- 1. Pièce avec armoire : refusée
  refused := false;
  begin delete from public.rooms where id = r1;
  exception when sqlstate '23503' then refused := true; end;
  assert refused, 'pièce non vide : suppression refusée';

  -- 2. Armoire dont une étagère contient un livre : refusée (étape 6 : une armoire sans livre se supprime)
  refused := false;
  begin delete from public.cabinets where id = c1;
  exception when sqlstate '23503' then refused := true; end;
  assert refused, 'armoire avec livre : suppression refusée';

  -- 3. Étagère avec livre : refusée
  refused := false;
  begin delete from public.shelves where id = s1;
  exception when sqlstate '23503' then refused := true; end;
  assert refused, 'étagère avec livre : suppression refusée';
  assert (select shelf_id from public.copies where book_id = bk) = s1, 'le livre reste rangé';

  -- 4. Éléments vides : acceptés (étagère vide : seulement la dernière de l'armoire, étape 6)
  delete from public.shelves where id = s2;
  get diagnostics n = row_count;
  assert n = 1, 'étagère vide supprimée';
  delete from public.rooms where id = r2;
  get diagnostics n = row_count;
  assert n = 1, 'pièce vide supprimée';

  -- 5. Après avoir vidé : on peut supprimer de bas en haut
  delete from public.copies where book_id = bk;
  delete from public.shelves where id = s1;
  delete from public.cabinets where id = c1;
  delete from public.rooms where id = r1;
  assert not exists (select 1 from public.rooms where id in (r1, r2)), 'tout est supprimé';
end $$;
rollback;

-- 6. La cascade légitime (suppression de la librairie) reste possible (en propriétaire de la base).
begin;
do $$
declare u uuid; lib uuid; r uuid; c uuid; s uuid; bk uuid;
begin
  select id into u from neon_auth."user" where email = 'a@test.invalid';
  insert into public.libraries (name, created_by) values ('À supprimer', u) returning id into lib;
  insert into public.rooms (library_id, name) values (lib, 'P') returning id into r;
  insert into public.cabinets (room_id, name) values (r, 'A') returning id into c;
  insert into public.shelves (cabinet_id, name, width_cm) values (c, 'E', 50) returning id into s;
  insert into public.books (isbn, title, source) values ('9780000002022', 'Cascade', 'manual') returning id into bk;
  insert into public.copies (library_id, book_id, shelf_id) values (lib, bk, s);
  delete from public.libraries where id = lib;
  assert not exists (select 1 from public.rooms where id = r), 'cascade librairie > pièce';
  assert not exists (select 1 from public.shelves where id = s), 'cascade jusqu''aux étagères';
  assert not exists (select 1 from public.copies where book_id = bk), 'cascade jusqu''aux exemplaires';
end $$;
rollback;

select 'OK : 02_refuse_delete_not_empty' as resultat;
