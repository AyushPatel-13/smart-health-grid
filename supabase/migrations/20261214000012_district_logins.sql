-- Smart Health Grid — district-wise staff logins for Madhya Pradesh.
--
-- Every Madhya Pradesh district gets a District Admin login and every
-- directory centre a staff login. The first time someone from a district signs
-- in, SIMULATED operational records (stock, beds, staff rosters, attendance,
-- tests, daily patient numbers) are generated for that district's centres so
-- the staff screens have something to show. They are not real figures and the
-- staff screens say so. Until then, directory centres stay hidden from staff.

alter table public.districts add column if not exists simulated_at timestamptz;
alter table public.health_centres add column if not exists simulated boolean not null default false;

-- Staff see a directory centre once its district has simulated records.
create or replace function public.can_read_facility(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.health_centres h on h.id = fid and (not h.is_directory or h.simulated)
    where p.id = auth.uid() and p.is_active and (
      (p.role in ('district_admin', 'read_only') and (p.district_id is null or h.district_id = p.district_id))
      or (p.role = 'facility_staff' and p.facility_id = fid)
    )
  )
$$;

create or replace function public.can_write_facility(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.health_centres h on h.id = fid and (not h.is_directory or h.simulated)
    where p.id = auth.uid() and p.is_active and (
      (p.role = 'district_admin' and (p.district_id is null or h.district_id = p.district_id))
      or (p.role = 'facility_staff' and p.facility_id = fid)
    )
  )
$$;

create or replace function public.can_admin_facility(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.health_centres h on h.id = fid and (not h.is_directory or h.simulated)
    where p.id = auth.uid() and p.is_active and p.role = 'district_admin'
      and (p.district_id is null or h.district_id = p.district_id)
  )
$$;

drop policy if exists districts_select on public.districts;
create policy districts_select on public.districts for select to authenticated
  using (
    (not is_directory or simulated_at is not null) and (
      exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active
              and p.role <> 'facility_staff' and p.district_id is null)
      or id = public.current_district_id()
    )
  );

-- Bulk loads (the simulated records) skip the per-row "last updated" touch.
create or replace function public.touch_facility_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('shg.bulk_load', true), '') = 'on' then return new; end if;
  update public.health_centres set last_data_update = now() where id = new.facility_id;
  return new;
end $$;
revoke execute on function public.touch_facility_update() from public;
