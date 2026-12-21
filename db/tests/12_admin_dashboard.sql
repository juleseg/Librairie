-- Test des fonctions d'admin pour le dashboard (migration 20261221190000, D-librairie-3).
-- Prérequis : comptes a@test.invalid, b@test.invalid, c@test.invalid. A devient administrateur le temps du test.
-- À lancer avec le propriétaire de la base. Tout est annulé à la fin (sous-transaction annulée).

\set ON_ERROR_STOP 1

do $outer$
declare
  uid_a text; uid_b text; uid_c text; refused boolean; rec record; n int; changed boolean; h text;
begin
  perform auth.user_id();
  select id::text into uid_a from neon_auth."user" where email = 'a@test.invalid';
  select id::text into uid_b from neon_auth."user" where email = 'b@test.invalid';
  select id::text into uid_c from neon_auth."user" where email = 'c@test.invalid';

  begin
    delete from private.admins;
    insert into private.admins (user_id) values (uid_a::uuid);
    set local role authenticated;

    -- B et C signalent le même ISBN ; B n'a pas le droit de lire les fonctions d'admin.
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    perform public.report_missing('9782818909775', 'Les Profs');
    foreach h in array array['reporters', 'announcements', 'set_admin'] loop
      refused := false;
      begin
        case h
          when 'reporters' then perform * from public.admin_missing_reporters('9782818909775');
          when 'announcements' then perform * from public.admin_announcements();
          else perform public.admin_set_admin(uid_b::uuid, true);
        end case;
      exception when insufficient_privilege then refused := true; end;
      assert refused, format('B refusé : %s', h);
    end loop;
    reset role;  -- tout se passe dans une transaction (même now()) : on vieillit le signalement de B.
    update public.missing_reports set created_at = created_at - interval '1 hour' where user_id = uid_b::uuid;
    set local role authenticated;
    perform set_config('request.jwt.claims', json_build_object('sub', uid_c, 'role', 'authenticated')::text, true);
    perform public.report_missing('9782818909775');

    -- A : qui l'a signalé (le plus récent d'abord).
    perform set_config('request.jwt.claims', json_build_object('sub', uid_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.admin_missing_reporters('9782818909775');
    assert n = 2, 'deux signalements';
    select * into rec from public.admin_missing_reporters('9782818909775') limit 1;
    assert rec.email = 'c@test.invalid' and rec.note is null and rec.resolved_at is null, 'C en premier, sans note';
    select * into rec from public.admin_missing_reporters('9782818909775') where email = 'b@test.invalid';
    assert rec.name = 'B' and rec.note = 'Les Profs' and rec.reported_at is not null, 'B avec sa note';
    perform public.resolve_missing_report('9782818909775');
    select count(*) into n from public.admin_missing_reporters('9782818909775') where resolved_at is not null;
    assert n = 2, 'traités';
    select count(*) into n from public.admin_missing_reporters('9780000000000');
    assert n = 0, 'ISBN inconnu : rien';

    -- Annonces : deux envois, une ligne par envoi, la plus récente d'abord ; lecture comptée.
    select count(*) into n from public.admin_announcements();
    assert n = 0, 'aucune annonce au départ';
    perform public.admin_announce('Première');
    reset role;
    update public.notifications set created_at = created_at - interval '1 hour' where message = 'Première';
    set local role authenticated;
    perform public.admin_announce('Seconde');
    reset role;
    update public.notifications set read_at = now()
      where kind = 'announcement' and message = 'Seconde' and user_id in (uid_a::uuid, uid_b::uuid);
    set local role authenticated;
    select count(*) into n from public.admin_announcements();
    assert n = 2, 'deux envois';
    select * into rec from public.admin_announcements() limit 1;
    assert rec.message = 'Seconde' and rec.actor_name = 'A' and rec.recipients = 3 and rec.read = 2, 'Seconde : 3 comptes, lue par 2';
    select count(*) into n from public.admin_announcements(1);
    assert n = 1, 'limite';

    -- Admins : nommer B, deux fois (rien ne change), le retirer ; refus self, gone, last_admin.
    changed := public.admin_set_admin(uid_b::uuid, true);
    assert changed, 'B nommé';
    changed := public.admin_set_admin(uid_b::uuid, true);
    assert not changed, 'B déjà admin';
    select is_admin into rec from public.admin_users() where email = 'b@test.invalid';
    assert rec.is_admin, 'admin_users voit B admin';
    changed := public.admin_set_admin(uid_b::uuid, false);
    assert changed, 'B retiré';
    changed := public.admin_set_admin(uid_c::uuid, false);
    assert not changed, 'C n''était pas admin';

    h := null;
    begin perform public.admin_set_admin(uid_a::uuid, false);
    exception when raise_exception then get stacked diagnostics h = pg_exception_hint; end;
    assert h = 'self', 'retirer son propre compte refusé';
    h := null;
    begin perform public.admin_set_admin(gen_random_uuid(), true);
    exception when raise_exception then get stacked diagnostics h = pg_exception_hint; end;
    assert h = 'gone', 'compte inconnu refusé';

    -- « last_admin » : l'appelant est admin et ne peut pas se retirer, donc retirer un autre compte
    -- laisse toujours au moins un admin ; le refus ne sert qu'en cas de retraits simultanés (verrou).
    -- On vérifie qu'avec A et B, B peut retirer A et rester seul admin.
    perform public.admin_set_admin(uid_b::uuid, true);
    perform set_config('request.jwt.claims', json_build_object('sub', uid_b, 'role', 'authenticated')::text, true);
    changed := public.admin_set_admin(uid_a::uuid, false);
    assert changed, 'B retire A';
    select count(*) into n from public.admin_users() where is_admin;
    assert n = 1 and public.am_i_admin(), 'B seul admin';

    raise exception 'rollback_ok';
  exception when others then
    if sqlerrm <> 'rollback_ok' then raise; end if;
  end;
  raise notice '12_admin_dashboard : OK';
end
$outer$;
