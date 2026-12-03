-- 5. À l'inscription : création d'une librairie personnelle et du lien owner.
-- Le nom peut être fourni par le front dans les métadonnées d'inscription (clé « library_name »),
-- pour qu'il soit dans la langue de l'utilisateur. Sinon : « Ma librairie ».
-- Le lien owner est créé par le trigger libraries_add_owner.

create or replace function private.create_personal_library()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.libraries (name, created_by)
  values (
    coalesce(
      nullif(left(trim(new.raw_user_meta_data ->> 'library_name'), 100), ''),
      'Ma librairie'
    ),
    new.id
  );
  return new;
end;
$$;

revoke all on function private.create_personal_library() from public;

create trigger on_auth_user_created_library
  after insert on auth.users
  for each row execute function private.create_personal_library();
