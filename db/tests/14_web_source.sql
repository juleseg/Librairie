-- Test de la source « web » (migration 20261221220000) : admin_book_found l'accepte, une source inconnue est refusée.
-- Prérequis : comptes a@test.invalid et b@test.invalid. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; jwt_a text; jwt_b text; n int; refused boolean; v_src text;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  jwt_a := json_build_object('sub', uid_a, 'role', 'authenticated')::text;
  jwt_b := json_build_object('sub', uid_b, 'role', 'authenticated')::text;

  begin
    delete from private.admins;
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    perform set_config('request.jwt.claims', jwt_b, true);
    perform public.ensure_personal_library('Chez B');
    perform public.report_missing('9782412082546');

    perform set_config('request.jwt.claims', jwt_a, true);
    n := public.admin_book_found('9782412082546', 'Coffret - Brunch lucky day', '{}', null, null, 'web');
    if n <> 1 then raise exception 'web : 1 compte attendu, % obtenu', n; end if;
    reset role;
    select source into v_src from public.books where isbn = '9782412082546';
    if v_src <> 'web' then raise exception 'source web attendue, % obtenue', v_src; end if;
    set local role authenticated;

    -- Fiche nouvelle avec une source inconnue : refusée par la contrainte.
    perform set_config('request.jwt.claims', jwt_b, true);
    perform public.report_missing('9782353483525');
    perform set_config('request.jwt.claims', jwt_a, true);
    refused := false;
    begin perform public.admin_book_found('9782353483525', 'X', '{}', null, null, 'nimporte');
    exception when others then refused := true; end;
    if not refused then raise exception 'source inconnue acceptée'; end if;

    raise notice 'OK 14_web_source';
    raise exception 'rollback' using errcode = 'P0002';
  exception when sqlstate 'P0002' then null;
  end;
end
$outer$;
