-- Test de l'ajout d'ami par pseudo ou code (migration 20261220160000, 0.12.0).
-- Comptes : a@ et b@ (confirmés) @test.invalid. Tout est annulé à la fin.

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; code_b text; refused boolean; rec record; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  begin
    set local role authenticated;

    -- B : son code (créé à la demande, stable) et son pseudo.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select friend_code into code_b from public.my_profile();
    assert code_b ~ '^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$', 'code ami de 8 caractères';
    assert (select friend_code from public.my_profile()) = code_b, 'code stable';
    assert public.set_username(' @Bob.Test ') = 'bob.test', 'pseudo en minuscules, sans @';
    refused := false;
    begin perform public.set_username('x'); exception when check_violation then refused := true; end;
    assert refused, 'pseudo trop court';
    refused := false;
    begin perform * from public.profiles; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas d''accès direct aux profils';

    -- A : pseudo déjà pris, pseudo inconnu, puis ajout par pseudo.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    refused := false;
    begin perform public.set_username('bob.test'); exception when unique_violation then refused := true; end;
    assert refused, 'pseudo déjà pris';
    refused := false;
    begin perform public.add_friend('@personne'); exception when no_data_found then refused := true; end;
    assert refused, 'pseudo inconnu';
    refused := false;
    begin perform public.add_friend((select friend_code from public.my_profile())); exception when check_violation then refused := true; end;
    assert refused, 'pas soi-même par son code';
    assert public.add_friend('@bob.test') = 'sent', 'demande par pseudo';
    -- Le même par code (avec tiret, minuscules) : la même demande, pas une deuxième.
    assert public.add_friend(lower(left(code_b, 4) || '-' || right(code_b, 4))) = 'sent', 'demande par code';
    select count(*) into n from public.my_friends() where state = 'outgoing' and user_id = uid_b::uuid;
    assert n = 1, 'une seule demande';
    select * into rec from public.my_friends() where user_id = uid_b::uuid;
    assert rec.email is null and rec.username = 'bob.test', 'l''e-mail de B n''est pas révélé, le pseudo oui';
    -- Par e-mail aussi : toujours la même demande.
    assert public.add_friend('b@test.invalid') = 'sent', 'demande par e-mail';
    select count(*) into n from public.my_friends() where user_id = uid_b::uuid;
    assert n = 1, 'toujours une seule demande';

    -- B accepte.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    select * into rec from public.my_friends() where state = 'incoming';
    assert rec.user_id = uid_a::uuid and rec.email is null, 'B voit la demande de A, sans son e-mail';
    perform public.answer_friend(rec.friendship_id, true);
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert public.add_friend('@bob.test') = 'already', 'déjà amis';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '07_friend_codes : OK';
end
$outer$;
