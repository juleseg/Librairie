-- 8. Étagères numérotées automatiquement (étape 6, D-027 à D-029)
--
-- Une étagère n'a plus de nom propre : elle est identifiée par son numéro (sort_order), continu
-- (1, 2, 3… sans trou) dans son armoire. L'appli calcule le nom affiché (« Étagère 2 » / « Shelf 2 »)
-- à partir du numéro et de la langue. La colonne shelves.name est CONSERVÉE : la version publiée
-- (racine) la lit encore. Elle est maintenant remplie par la base (« Étagère N », en français) et ne
-- peut plus être choisie ; c'est un repli d'affichage, pas une donnée.
--
-- Ce que fait la migration, dans l'ordre :
--   1. cabinets.shelf_width_cm : largeur commune de l'armoire (défaut 80), utilisée pour les étagères ajoutées ;
--   2. renumérotation des étagères existantes de chaque armoire, dans l'ordre actuel (sort_order, puis id) ;
--      les exemplaires pointent sur l'identifiant de l'étagère : les livres restent à leur place ;
--   3. numérotation continue garantie par la base : index unique + triggers (insertion, mise à jour, suppression) ;
--   4. suppression d'une étagère : seulement la dernière de l'armoire, et seulement si elle est vide ;
--   5. suppression d'une armoire : refusée seulement si ses étagères contiennent des livres
--      (ses étagères vides partent avec elle) ; remplace la règle « armoire avec étagères » de D-021 ;
--   6. deux fonctions appelées par l'appli : create_cabinet() et set_shelf_count().
--
-- Compatibilité avec la version publiée : elle insère encore des étagères une par une (numéro attribué
-- par la base), les renomme (ignoré : le nom suit le numéro) et modifie leur largeur (inchangé).
-- Seul changement visible pour elle : supprimer une étagère qui n'est pas la dernière est refusé.

-- 1. Largeur commune de l'armoire --------------------------------------------------------------
alter table public.cabinets
  add column shelf_width_cm numeric(6, 1) not null default 80
  check (shelf_width_cm between 1 and 500);

-- Armoires existantes : la largeur la plus fréquente de leurs étagères (à égalité : la première).
update public.cabinets c
set shelf_width_cm = w.width_cm
from (
  select distinct on (x.cabinet_id) x.cabinet_id, x.width_cm
  from (
    select s.cabinet_id, s.width_cm, count(*) as n, min(s.sort_order) as first_order
    from public.shelves s
    where s.width_cm between 1 and 500
    group by s.cabinet_id, s.width_cm
  ) x
  order by x.cabinet_id, x.n desc, x.first_order
) w
where w.cabinet_id = c.id;

grant insert (shelf_width_cm) on public.cabinets to authenticated;

-- 2. Renumérotation des étagères existantes ----------------------------------------------------
update public.shelves s
set sort_order = r.rn
from (
  select id, row_number() over (partition by cabinet_id order by sort_order, id) as rn
  from public.shelves
) r
where r.id = s.id and s.sort_order is distinct from r.rn;

update public.shelves
set name = 'Étagère ' || sort_order
where name is distinct from 'Étagère ' || sort_order;

-- 3. Numérotation continue garantie ------------------------------------------------------------
drop index public.shelves_cabinet_id_idx;
create unique index shelves_cabinet_order_key on public.shelves (cabinet_id, sort_order);
alter table public.shelves add constraint shelves_sort_order_positive check (sort_order >= 1);

-- Insertion : le numéro est toujours « dernier + 1 » (celui que le client envoie est ignoré), 30 étagères
-- au plus par armoire, nom rempli par la base. Un verrou par armoire évite deux numéros identiques.
create or replace function private.shelves_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_last integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('shelves:' || new.cabinet_id::text, 0));
  select coalesce(max(s.sort_order), 0) into v_last from public.shelves s where s.cabinet_id = new.cabinet_id;
  if v_last >= 30 then
    raise exception 'max_shelves: une armoire a 30 étagères au plus' using errcode = '23514';
  end if;
  new.sort_order := v_last + 1;
  new.name := 'Étagère ' || new.sort_order;
  return new;
end;
$$;

-- Mise à jour : ni déplacement, ni changement de numéro ; le nom suit toujours le numéro.
create or replace function private.shelves_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.cabinet_id is distinct from old.cabinet_id or new.sort_order is distinct from old.sort_order then
    raise exception 'Une étagère ne peut être ni déplacée ni renumérotée' using errcode = '42501';
  end if;
  new.name := 'Étagère ' || old.sort_order;
  return new;
end;
$$;

-- Suppression directe : seulement la dernière étagère de l'armoire, et seulement si elle est vide.
-- Quand c'est l'armoire qui disparaît (cascade), elle n'existe déjà plus : tout reste possible.
-- SECURITY DEFINER : le contrôle doit voir tout le contenu, quelle que soit la RLS.
-- Erreurs (SQLSTATE 23503) : « not_empty: shelves=N » et « not_last: shelves=N ».
create or replace function private.shelves_before_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.cabinets c where c.id = old.cabinet_id) then
    if exists (select 1 from public.copies x where x.shelf_id = old.id) then
      raise exception 'not_empty: shelves=%', old.sort_order using errcode = '23503';
    end if;
    if exists (select 1 from public.shelves s where s.cabinet_id = old.cabinet_id and s.sort_order > old.sort_order) then
      raise exception 'not_last: shelves=%', old.sort_order using errcode = '23503';
    end if;
  end if;
  return old;
end;
$$;

revoke all on function private.shelves_before_insert() from public;
revoke all on function private.shelves_before_update() from public;
revoke all on function private.shelves_before_delete() from public;

drop trigger shelves_sort_order on public.shelves;
drop trigger shelves_keep_library on public.shelves;
drop trigger shelves_refuse_delete on public.shelves;

create trigger shelves_before_insert before insert on public.shelves
  for each row execute function private.shelves_before_insert();
create trigger shelves_before_update before update on public.shelves
  for each row execute function private.shelves_before_update();
create trigger shelves_before_delete before delete on public.shelves
  for each row execute function private.shelves_before_delete();

revoke update (cabinet_id, sort_order) on public.shelves from authenticated;

-- 5. Armoire : refusée seulement si ses étagères contiennent des livres -----------------------
create or replace function private.refuse_delete_not_empty()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_table_name = 'rooms' then
    if exists (select 1 from public.cabinets c where c.room_id = old.id)
       and exists (select 1 from public.libraries l where l.id = old.library_id) then
      raise exception 'not_empty: la pièce contient des armoires' using errcode = '23503';
    end if;
  elsif tg_table_name = 'cabinets' then
    if exists (
         select 1 from public.copies x join public.shelves s on s.id = x.shelf_id where s.cabinet_id = old.id
       )
       and exists (select 1 from public.rooms r where r.id = old.room_id) then
      raise exception 'not_empty: l''armoire contient des livres' using errcode = '23503';
    end if;
  end if;
  return old;
end;
$$;

-- 6. Fonctions appelées par l'appli (exécutées avec les droits de l'appelant : la RLS s'applique) --
-- Erreurs : « bad_name », « bad_shelf_count », « bad_width » (SQLSTATE 23514), « not_found » (P0002),
--           « not_empty: shelves=5,6 » (23503), « max_shelves » (23514).

create or replace function public.create_cabinet(
  p_room_id uuid,
  p_name text,
  p_shelf_count integer default 5,
  p_width_cm numeric default 80
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_name text := trim(p_name);
  v_width numeric(6, 1);
  v_cabinet uuid;
begin
  if v_name is null or char_length(v_name) not between 1 and 100 then
    raise exception 'bad_name: nom de 1 à 100 caractères' using errcode = '23514';
  end if;
  if p_shelf_count is null or p_shelf_count not between 1 and 30 then
    raise exception 'bad_shelf_count: de 1 à 30 étagères' using errcode = '23514';
  end if;
  v_width := round(p_width_cm, 1);
  if v_width is null or v_width not between 1 and 500 then
    raise exception 'bad_width: largeur de 1 à 500 cm' using errcode = '23514';
  end if;
  if not exists (select 1 from public.rooms r where r.id = p_room_id) then
    raise exception 'not_found: pièce introuvable' using errcode = 'P0002';
  end if;

  insert into public.cabinets (room_id, name, shelf_width_cm)
  values (p_room_id, v_name, v_width)
  returning id into v_cabinet;

  -- Une étagère à la fois : le trigger attribue le numéro (1, 2, 3…) et le nom.
  for i in 1 .. p_shelf_count loop
    insert into public.shelves (cabinet_id, width_cm) values (v_cabinet, v_width);
  end loop;

  return v_cabinet;
end;
$$;

create or replace function public.set_shelf_count(p_cabinet_id uuid, p_count integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_width numeric(6, 1);
  v_current integer;
  v_full text;
begin
  if p_count is null or p_count not between 1 and 30 then
    raise exception 'bad_shelf_count: de 1 à 30 étagères' using errcode = '23514';
  end if;
  select c.shelf_width_cm into v_width from public.cabinets c where c.id = p_cabinet_id;
  if not found then
    raise exception 'not_found: armoire introuvable' using errcode = 'P0002';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('shelves:' || p_cabinet_id::text, 0));
  select coalesce(max(s.sort_order), 0) into v_current from public.shelves s where s.cabinet_id = p_cabinet_id;

  if p_count > v_current then
    -- Ajout : à la suite, avec la largeur commune de l'armoire.
    for i in v_current + 1 .. p_count loop
      insert into public.shelves (cabinet_id, width_cm) values (p_cabinet_id, v_width);
    end loop;
  elsif p_count < v_current then
    -- Retrait : seulement les dernières, et seulement si elles sont vides (sinon on dit lesquelles).
    select string_agg(s.sort_order::text, ',' order by s.sort_order) into v_full
    from public.shelves s
    where s.cabinet_id = p_cabinet_id
      and s.sort_order > p_count
      and exists (select 1 from public.copies x where x.shelf_id = s.id);
    if v_full is not null then
      raise exception 'not_empty: shelves=%', v_full using errcode = '23503';
    end if;
    for i in reverse v_current .. p_count + 1 loop
      delete from public.shelves where cabinet_id = p_cabinet_id and sort_order = i;
    end loop;
  end if;
end;
$$;

revoke all on function public.create_cabinet(uuid, text, integer, numeric) from public, anonymous;
revoke all on function public.set_shelf_count(uuid, integer) from public, anonymous;
grant execute on function public.create_cabinet(uuid, text, integer, numeric) to authenticated;
grant execute on function public.set_shelf_count(uuid, integer) to authenticated;
