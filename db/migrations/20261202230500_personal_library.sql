-- 5. Librairie personnelle de chaque compte (+ lien owner).
--
-- Sur Neon, le propriétaire de la base n'a pas le droit TRIGGER sur neon_auth."user"
-- (droits accordés : SELECT et REFERENCES seulement) : un trigger d'inscription y est impossible.
-- Neon Auth ne stocke pas non plus de métadonnées d'inscription (pas de « library_name »).
--
-- Remplacement : le front appelle ensure_personal_library(nom) juste après chaque connexion
-- (POST <Data API>/rpc/ensure_personal_library, corps {"p_name": "<nom dans la langue du téléphone>"}).
-- - Si le compte n'a encore créé aucune librairie : en crée une (nom fourni, sinon « Ma librairie »).
-- - Sinon : ne fait rien et renvoie la plus ancienne librairie créée par ce compte.
-- Idempotente ; un verrou par utilisateur évite un doublon si deux onglets appellent en même temps.
-- Le lien owner est créé par le trigger libraries_add_owner.

create or replace function public.ensure_personal_library(p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_lib  uuid;
begin
  if v_user is null then
    raise exception 'Connexion requise' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('personal_library:' || v_user::text, 0));

  select l.id into v_lib
  from public.libraries l
  where l.created_by = v_user
  order by l.created_at
  limit 1;

  if v_lib is null then
    insert into public.libraries (name, created_by)
    values (
      coalesce(nullif(left(trim(p_name), 100), ''), 'Ma librairie'),
      v_user
    )
    returning id into v_lib;
  end if;

  return v_lib;
end;
$$;

revoke all on function public.ensure_personal_library(text) from public, anonymous;
grant execute on function public.ensure_personal_library(text) to authenticated;
