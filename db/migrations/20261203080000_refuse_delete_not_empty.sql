-- 7. Refus de suppression d'un emplacement qui n'est pas vide (étape 4, D-021)
--
-- Une pièce qui contient des armoires, une armoire qui contient des étagères, une étagère qui contient
-- des livres (copies) ne peut plus être supprimée directement. Avant : la suppression d'une pièce ou
-- d'une armoire entraînait celle de tout son contenu (ON DELETE CASCADE), et celle d'une étagère
-- rendait ses livres « non rangés » (ON DELETE SET NULL). Ces deux clés étrangères ne changent pas.
--
-- Le refus ne joue que pour une suppression directe. Quand c'est le parent qui disparaît
-- (suppression de la librairie ou de sa pièce, par cascade), le parent n'existe déjà plus au moment où
-- le trigger du fils s'exécute : la suppression par cascade reste donc possible.
--
-- SECURITY DEFINER : le contrôle doit voir tout le contenu, quelle que soit la RLS.
-- Erreur renvoyée : SQLSTATE 23503, message commençant par « not_empty: ».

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
    if exists (select 1 from public.shelves s where s.cabinet_id = old.id)
       and exists (select 1 from public.rooms r where r.id = old.room_id) then
      raise exception 'not_empty: l''armoire contient des étagères' using errcode = '23503';
    end if;
  elsif tg_table_name = 'shelves' then
    if exists (select 1 from public.copies x where x.shelf_id = old.id)
       and exists (select 1 from public.cabinets c where c.id = old.cabinet_id) then
      raise exception 'not_empty: l''étagère contient des livres' using errcode = '23503';
    end if;
  end if;
  return old;
end;
$$;

revoke all on function private.refuse_delete_not_empty() from public;

create trigger rooms_refuse_delete before delete on public.rooms
  for each row execute function private.refuse_delete_not_empty();
create trigger cabinets_refuse_delete before delete on public.cabinets
  for each row execute function private.refuse_delete_not_empty();
create trigger shelves_refuse_delete before delete on public.shelves
  for each row execute function private.refuse_delete_not_empty();
