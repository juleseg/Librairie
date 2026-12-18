-- Test du partage entre comptes (migration 20261218100000, étape 8) avec 3 comptes :
--   A = propriétaire, B = invité puis membre, C = étranger (adresse non confirmée).
-- Mêmes prérequis que 01_rls_two_users.sql : comptes a@, b@ (confirmés) et c@ (non confirmé) @test.invalid.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text;
  lib_a uuid; lib_b uuid; lib_x uuid; r uuid; tok uuid; tok2 uuid; tok3 uuid;
  refused boolean; rec record; lib_name text; n_b int;
begin
  perform auth.user_id();   -- charge l'extension JWT de la session (comme les tests 01 à 03)
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';
  assert (select "emailVerified" from neon_auth."user" where email = 'b@test.invalid'),
    'B doit avoir une adresse confirmée pour ce test (voir DATABASE.md § Tests)';

  begin   -- sous-transaction : tout est annulé par l'exception finale
    set local role authenticated;

    -- ===== A : sa librairie, invitation =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    -- Les comptes de test peuvent déjà avoir des librairies (branche Neon) : on compare à l'existant.
    lib_a := public.ensure_personal_library('Maison de A');
    select name into lib_name from public.libraries where id = lib_a;
    select * into rec from public.my_libraries() where id = lib_a;
    assert rec.role = 'owner' and rec.member_count = 1 and rec.owner_name = 'A', 'A : propriétaire, seul membre';
    assert (select count(*) from public.my_libraries() where is_personal) = 1, 'une seule librairie personnelle';

    tok := public.create_invitation(lib_a, '  B@Test.invalid ');
    assert (select email from public.invitations where token = tok) = 'b@test.invalid', 'adresse nettoyée';
    assert public.create_invitation(lib_a, 'b@test.invalid') = tok, 'invitation en attente réutilisée';

    refused := false;
    begin perform public.create_invitation(lib_a, 'pas-une-adresse');
    exception when others then refused := sqlerrm like 'bad_email:%'; end;
    assert refused, 'adresse invalide refusée';

    refused := false;
    begin perform public.create_invitation(lib_a, 'a@test.invalid');
    exception when others then refused := sqlerrm like 'already_member:%'; end;
    assert refused, 'inviter un membre (soi-même) refusé';

    -- Le propriétaire ne peut ni quitter ni supprimer sa ligne de membre
    refused := false;
    begin perform public.leave_library(lib_a);
    exception when others then refused := sqlerrm like 'owner_cannot_leave:%'; end;
    assert refused, 'le propriétaire ne quitte pas sa librairie';
    refused := false;
    begin delete from public.library_members where library_id = lib_a;
    exception when others then refused := sqlerrm like 'owner_cannot_leave:%'; end;
    assert refused, 'le propriétaire ne supprime pas sa ligne';

    -- ===== C : étranger, adresse non confirmée =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_c, 'role', 'authenticated')::text, true);
    select * into rec from public.invitation_info(tok);
    assert rec.state = 'pending' and not coalesce(rec.email_matches, false), 'C voit le lien mais ce n''est pas son adresse';
    assert (select count(*) from public.my_invitations()) = 0, 'C : aucune invitation';
    refused := false;
    begin perform public.accept_invitation(tok);
    exception when others then refused := sqlerrm like 'email_not_verified:%'; end;
    assert refused, 'C non confirmé ne peut pas accepter';
    refused := false;
    begin perform * from public.library_members_list(lib_a);
    exception when others then refused := sqlerrm like 'forbidden:%'; end;
    assert refused, 'C ne voit pas les membres de A';
    refused := false;
    begin perform public.create_invitation(lib_a, 'c@test.invalid');
    exception when others then refused := sqlerrm like 'forbidden:%'; end;
    assert refused, 'C ne peut pas inviter chez A';
    assert (select count(*) from public.libraries where id = lib_a) = 0, 'C ne voit pas la librairie de A';

    -- ===== B : voit l'invitation, accepte =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    lib_b := public.ensure_personal_library('Chez B');
    n_b := (select count(*) from public.my_libraries());
    select * into rec from public.my_invitations();
    assert rec.token = tok and rec.library_name = lib_name and rec.owner_name = 'A', 'B voit son invitation sur l''accueil';
    select * into rec from public.invitation_info(tok);
    assert rec.state = 'pending' and rec.email_matches and rec.library_name = lib_name, 'B : lien valide pour lui';
    refused := false;
    begin perform * from public.library_members_list(lib_a);
    exception when others then refused := sqlerrm like 'forbidden:%'; end;
    assert refused, 'B pas encore membre : pas de liste';

    assert public.accept_invitation(tok) = lib_a, 'B accepte';
    assert (select state from public.invitation_info(tok)) = 'member', 'lien déjà utilisé : déjà membre';
    refused := false;
    begin perform public.accept_invitation(tok);
    exception when others then refused := sqlerrm like 'invitation_invalid:%'; end;
    assert refused, 'lien à usage unique';
    assert (select count(*) from public.my_invitations()) = 0, 'plus d''invitation en attente';

    assert (select count(*) from public.my_libraries()) = n_b + 1, 'B : une librairie de plus';
    assert (select is_personal from public.my_libraries() limit 1) and (select id from public.my_libraries() limit 1) = lib_b,
      'la librairie personnelle vient en premier';
    select * into rec from public.my_libraries() where id = lib_a;
    assert rec.role = 'member' and not rec.is_personal and rec.member_count = 2, 'B membre chez A';
    assert (select array_agg(role order by joined_at) from public.library_members_list(lib_a)) = array['owner','member'], 'liste des membres';
    assert (select is_me from public.library_members_list(lib_a) where role = 'member'), 'B se reconnaît';
    assert (select email from public.library_members_list(lib_a) where role = 'owner') = 'a@test.invalid', 'e-mail du propriétaire';

    -- Membre : range, mais n'invite pas, ne renomme pas, ne retire personne, ne change pas de rôle
    insert into public.rooms (library_id, name) values (lib_a, 'Pièce de B') returning id into r;
    refused := false;
    begin perform public.create_invitation(lib_a, 'c@test.invalid');
    exception when others then refused := sqlerrm like 'forbidden:%'; end;
    assert refused, 'un membre n''invite pas';
    update public.libraries set name = 'Piratée' where id = lib_a;
    assert (select name from public.libraries where id = lib_a) = lib_name, 'un membre ne renomme pas';
    refused := false;
    begin perform public.remove_member(lib_a, uid_a::uuid);
    exception when others then refused := sqlerrm like 'forbidden:%'; end;
    assert refused, 'un membre ne retire personne';
    refused := false;
    begin update public.library_members set role = 'owner' where library_id = lib_a and user_id = uid_b::uuid;
    exception when insufficient_privilege then refused := true; end;
    assert refused, 'aucun changement de rôle';
    delete from public.libraries where id = lib_a;
    assert (select count(*) from public.libraries where id = lib_a) = 1, 'un membre ne supprime pas la librairie';

    -- B quitte
    perform public.leave_library(lib_a);
    assert (select count(*) from public.my_libraries()) = n_b, 'B a quitté';
    assert (select count(*) from public.rooms where id = r) = 0, 'B ne voit plus rien chez A';

    -- ===== A : la pièce de B reste ; réinvite, B refuse ; réinvite, B accepte, A le retire =====
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert (select count(*) from public.rooms where id = r) = 1, 'ce que B a rangé reste chez A';
    assert (select count(*) from public.library_members_list(lib_a)) = 1, 'A seul';
    tok2 := public.create_invitation(lib_a, 'b@test.invalid');
    assert tok2 <> tok, 'nouvelle invitation après acceptation';

    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.decline_invitation(tok2);
    assert (select state from public.invitation_info(tok2)) = 'declined', 'invitation refusée';

    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    tok3 := public.create_invitation(lib_a, 'b@test.invalid');
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.accept_invitation(tok3);
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    perform public.remove_member(lib_a, uid_b::uuid);
    assert (select count(*) from public.library_members_list(lib_a)) = 1, 'B retiré';
    refused := false;
    begin perform public.remove_member(lib_a, uid_b::uuid);
    exception when others then refused := sqlerrm like 'not_found:%'; end;
    assert refused, 'retirer deux fois : introuvable';

    -- Invitation expirée (date vieillie en propriétaire de la base)
    tok := public.create_invitation(lib_a, 'b@test.invalid');
    reset role;
    update public.invitations set created_at = now() - interval '15 days' where token = tok;
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    assert (select state from public.invitation_info(tok)) = 'expired', 'invitation expirée';
    assert (select count(*) from public.my_invitations()) = 0, 'expirée : pas sur l''accueil';
    refused := false;
    begin perform public.accept_invitation(tok);
    exception when others then refused := sqlerrm like 'invitation_invalid:%'; end;
    assert refused, 'expirée : refusée';
    assert (select count(*) from public.invitation_info(gen_random_uuid())) = 0, 'lien inconnu : rien';

    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    tok2 := public.create_invitation(lib_a, 'b@test.invalid');
    assert tok2 <> tok, 'expirée : remplacée par une nouvelle';

    -- La suppression d'une librairie entière reste possible (cascade sur les membres)
    insert into public.libraries (name) values ('À supprimer') returning id into lib_x;
    delete from public.libraries where id = lib_x;
    assert (select count(*) from public.libraries where id = lib_x) = 0, 'librairie supprimée avec son propriétaire';

    raise exception 'TEST_OK';
  exception when others then
    if sqlerrm <> 'TEST_OK' then raise; end if;
  end;
end
$outer$;

select 'OK : 04_sharing' as resultat;
