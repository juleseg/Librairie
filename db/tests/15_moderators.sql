-- Test du rôle modérateur (migration 20261221230000). A admin, B modérateur, C simple compte.
-- Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text; jwt_a text; jwt_b text; jwt_c text; refused boolean; v text; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';
  jwt_a := json_build_object('sub', uid_a, 'role', 'authenticated')::text;
  jwt_b := json_build_object('sub', uid_b, 'role', 'authenticated')::text;
  jwt_c := json_build_object('sub', uid_c, 'role', 'authenticated')::text;

  begin
    delete from private.admins; delete from private.moderators;
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    -- C (simple compte) ne peut pas se nommer modérateur ; A le peut pour B.
    perform set_config('request.jwt.claims', jwt_c, true);
    refused := false;
    begin perform public.admin_set_moderator(uid_c::uuid, true); exception when sqlstate '42501' then refused := true; end;
    if not refused then raise exception 'C a pu nommer un modérateur'; end if;
    if public.admin_my_role() is not null then raise exception 'C a un rôle'; end if;

    perform set_config('request.jwt.claims', jwt_a, true);
    if public.admin_my_role() <> 'admin' then raise exception 'A devrait être admin'; end if;
    if not public.admin_set_moderator(uid_b::uuid, true) then raise exception 'nomination de B'; end if;
    if public.admin_set_moderator(uid_b::uuid, true) then raise exception 'double nomination'; end if;
    select count(*) into n from public.admin_moderators();
    if n <> 1 then raise exception '1 modérateur attendu, %', n; end if;

    -- C signale, B (modérateur) traite les introuvables.
    perform set_config('request.jwt.claims', jwt_c, true);
    perform public.ensure_personal_library('Chez C');
    perform public.report_missing('9782353484966');

    perform set_config('request.jwt.claims', jwt_b, true);
    if public.admin_my_role() <> 'moderator' then raise exception 'B devrait être modérateur'; end if;
    if public.am_i_admin() then raise exception 'B ne doit pas être admin'; end if;
    perform * from public.missing_report_list();
    perform * from public.admin_missing_reporters('9782353484966');
    n := public.admin_book_found('9782353484966', 'Hirayasumi. 10', array['Keigo Shinzo'], null, null, 'web');
    if n <> 1 then raise exception 'B : 1 compte attendu, %', n; end if;
    perform public.resolve_missing_report('9782353484966', false);

    -- B n'a pas accès au reste.
    foreach v in array array['admin_users','admin_stats','admin_moderators','admin_announcements'] loop
      refused := false;
      begin execute format('select * from public.%I()', v); exception when sqlstate '42501' then refused := true; end;
      if not refused then raise exception 'B a pu appeler %', v; end if;
    end loop;
    refused := false;
    begin perform public.admin_announce('x'); exception when sqlstate '42501' then refused := true; end;
    if not refused then raise exception 'B a pu annoncer'; end if;
    refused := false;
    begin perform public.admin_set_moderator(uid_c::uuid, true); exception when sqlstate '42501' then refused := true; end;
    if not refused then raise exception 'B a pu nommer un modérateur'; end if;
    refused := false;
    begin perform public.admin_set_admin(uid_b::uuid, true); exception when sqlstate '42501' then refused := true; end;
    if not refused then raise exception 'B a pu se nommer admin'; end if;

    -- A retire B : B perd l'accès.
    perform set_config('request.jwt.claims', jwt_a, true);
    if not public.admin_set_moderator(uid_b::uuid, false) then raise exception 'retrait de B'; end if;
    perform set_config('request.jwt.claims', jwt_b, true);
    refused := false;
    begin perform * from public.missing_report_list(); exception when sqlstate '42501' then refused := true; end;
    if not refused then raise exception 'B retiré a encore accès'; end if;

    raise notice '15_moderators : OK';
    raise exception 'rollback' using errcode = 'P0002';
  exception when sqlstate 'P0002' then null;
  end;
end
$outer$;
