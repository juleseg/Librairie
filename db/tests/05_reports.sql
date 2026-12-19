-- Test des signalements de livres introuvables (migration 20261219200000, 0.9.0).
-- Prérequis : comptes a@test.invalid et b@test.invalid. A devient administrateur le temps du test.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; refused boolean; rec record; n int;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';

  begin
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    -- B signale deux fois le même ISBN (une seule ligne, note gardée), puis un autre.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.report_missing('9782818909775', 'Les Profs – En vacances');
    perform public.report_missing('9782818909775', null);
    perform public.report_missing('9791032705384');
    assert not public.am_i_admin(), 'B n''est pas administrateur';
    refused := false;
    begin perform * from public.missing_report_list(); exception when insufficient_privilege then refused := true; end;
    assert refused, 'B ne voit pas la liste';
    refused := false;
    begin perform * from public.missing_reports; exception when insufficient_privilege then refused := true; end;
    assert refused, 'pas d''accès direct à la table';
    refused := false;
    begin perform public.report_missing('123'); exception when check_violation then refused := true; end;
    assert refused, 'ISBN invalide refusé';

    -- A (administrateur) signale aussi, voit la liste, marque traité.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    assert public.am_i_admin(), 'A est administrateur';
    perform public.report_missing('9782818909775');
    select * into rec from public.missing_report_list() where isbn = '9782818909775';
    assert rec.reports = 2 and rec.notes = array['Les Profs – En vacances'] and not rec.resolved, 'liste : 2 signalements, note';
    select count(*) into n from public.missing_report_list();
    assert n = 2, 'deux ISBN signalés';
    perform public.resolve_missing_report('9782818909775');
    select * into rec from public.missing_report_list() where isbn = '9782818909775';
    assert rec.resolved, 'marqué traité';
    select isbn into rec from public.missing_report_list() limit 1;
    assert rec.isbn = '9791032705384', 'les non traités d''abord';

    -- Nouveau signalement : rouvert.
    perform public.report_missing('9782818909775');
    select * into rec from public.missing_report_list() where isbn = '9782818909775';
    assert not rec.resolved, 'rouvert par un nouveau signalement';

    -- Source bnf acceptée.
    reset role;
    insert into public.books (isbn, title, source) values ('9782818903391', 'Gladys, prof d''anglais', 'bnf');

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '05_reports : OK';
end
$outer$;
