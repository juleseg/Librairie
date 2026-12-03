-- 2. Emplacements : pièce > armoire > étagère (D-003)
-- sort_order est rempli automatiquement dans l'ordre de création (Q-02) et reste modifiable.

create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  library_id  uuid not null references public.libraries (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 100),
  sort_order  integer not null
);

create table public.cabinets (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 100),
  sort_order  integer not null
);

create table public.shelves (
  id          uuid primary key default gen_random_uuid(),
  cabinet_id  uuid not null references public.cabinets (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 1 and 100),
  width_cm    numeric(6, 1) not null check (width_cm > 0 and width_cm <= 10000),
  sort_order  integer not null
);

create index rooms_library_id_idx on public.rooms (library_id, sort_order);
create index cabinets_room_id_idx on public.cabinets (room_id, sort_order);
create index shelves_cabinet_id_idx on public.shelves (cabinet_id, sort_order);

create trigger rooms_sort_order before insert on public.rooms
  for each row execute function private.set_sort_order('library_id');
create trigger cabinets_sort_order before insert on public.cabinets
  for each row execute function private.set_sort_order('room_id');
create trigger shelves_sort_order before insert on public.shelves
  for each row execute function private.set_sort_order('cabinet_id');

-- Remontée vers la librairie (SECURITY DEFINER, hors API).
create or replace function private.library_of_room(p_room_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.library_id from public.rooms r where r.id = p_room_id;
$$;

create or replace function private.library_of_cabinet(p_cabinet_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.library_id
  from public.cabinets c
  join public.rooms r on r.id = c.room_id
  where c.id = p_cabinet_id;
$$;

create or replace function private.library_of_shelf(p_shelf_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.library_id
  from public.shelves s
  join public.cabinets c on c.id = s.cabinet_id
  join public.rooms r on r.id = c.room_id
  where s.id = p_shelf_id;
$$;

revoke all on function private.library_of_room(uuid) from public;
revoke all on function private.library_of_cabinet(uuid) from public;
revoke all on function private.library_of_shelf(uuid) from public;
grant execute on function private.library_of_room(uuid) to authenticated, service_role;
grant execute on function private.library_of_cabinet(uuid) to authenticated, service_role;
grant execute on function private.library_of_shelf(uuid) to authenticated, service_role;

-- Déplacer une armoire ou une étagère : seulement à l'intérieur de la même librairie.
create or replace function private.keep_same_library()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'cabinets' and new.room_id is distinct from old.room_id then
    if private.library_of_room(new.room_id) is distinct from private.library_of_room(old.room_id) then
      raise exception 'Une armoire ne peut pas changer de librairie' using errcode = '42501';
    end if;
  elsif tg_table_name = 'shelves' and new.cabinet_id is distinct from old.cabinet_id then
    if private.library_of_cabinet(new.cabinet_id) is distinct from private.library_of_cabinet(old.cabinet_id) then
      raise exception 'Une étagère ne peut pas changer de librairie' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.keep_same_library() from public;

create trigger cabinets_keep_library before update of room_id on public.cabinets
  for each row execute function private.keep_same_library();
create trigger shelves_keep_library before update of cabinet_id on public.shelves
  for each row execute function private.keep_same_library();

-- Droits (library_id d'une pièce n'est pas modifiable : pas de GRANT UPDATE dessus).
revoke all on public.rooms from public, anon, authenticated;
revoke all on public.cabinets from public, anon, authenticated;
revoke all on public.shelves from public, anon, authenticated;

grant select, delete on public.rooms to authenticated;
grant insert (id, library_id, name, sort_order) on public.rooms to authenticated;
grant update (name, sort_order) on public.rooms to authenticated;
grant all on public.rooms to service_role;

grant select, delete on public.cabinets to authenticated;
grant insert (id, room_id, name, sort_order) on public.cabinets to authenticated;
grant update (room_id, name, sort_order) on public.cabinets to authenticated;
grant all on public.cabinets to service_role;

grant select, delete on public.shelves to authenticated;
grant insert (id, cabinet_id, name, width_cm, sort_order) on public.shelves to authenticated;
grant update (cabinet_id, name, width_cm, sort_order) on public.shelves to authenticated;
grant all on public.shelves to service_role;

-- RLS : tout membre de la librairie lit et modifie ses emplacements.
alter table public.rooms enable row level security;
alter table public.cabinets enable row level security;
alter table public.shelves enable row level security;

create policy rooms_select on public.rooms for select to authenticated
  using (library_id in (select private.my_library_ids()));
create policy rooms_insert on public.rooms for insert to authenticated
  with check (library_id in (select private.my_library_ids()));
create policy rooms_update on public.rooms for update to authenticated
  using (library_id in (select private.my_library_ids()))
  with check (library_id in (select private.my_library_ids()));
create policy rooms_delete on public.rooms for delete to authenticated
  using (library_id in (select private.my_library_ids()));

create policy cabinets_select on public.cabinets for select to authenticated
  using (private.library_of_room(room_id) in (select private.my_library_ids()));
create policy cabinets_insert on public.cabinets for insert to authenticated
  with check (private.library_of_room(room_id) in (select private.my_library_ids()));
create policy cabinets_update on public.cabinets for update to authenticated
  using (private.library_of_room(room_id) in (select private.my_library_ids()))
  with check (private.library_of_room(room_id) in (select private.my_library_ids()));
create policy cabinets_delete on public.cabinets for delete to authenticated
  using (private.library_of_room(room_id) in (select private.my_library_ids()));

create policy shelves_select on public.shelves for select to authenticated
  using (private.library_of_cabinet(cabinet_id) in (select private.my_library_ids()));
create policy shelves_insert on public.shelves for insert to authenticated
  with check (private.library_of_cabinet(cabinet_id) in (select private.my_library_ids()));
create policy shelves_update on public.shelves for update to authenticated
  using (private.library_of_cabinet(cabinet_id) in (select private.my_library_ids()))
  with check (private.library_of_cabinet(cabinet_id) in (select private.my_library_ids()));
create policy shelves_delete on public.shelves for delete to authenticated
  using (private.library_of_cabinet(cabinet_id) in (select private.my_library_ids()));
