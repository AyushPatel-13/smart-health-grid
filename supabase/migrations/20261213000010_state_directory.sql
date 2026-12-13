-- Smart Health Grid — real Primary and Community Health Centres of Madhya Pradesh.
--
-- The government's public directory of centres (names, districts, map
-- locations) is loaded alongside the fictional demo district. Visitors can
-- find and book these centres on the public website. They are marked
-- is_directory and kept out of every staff screen, alert and forecast: the
-- project holds no stock, bed or staffing data for real centres and must
-- never invent any.

alter table public.districts add column if not exists is_directory boolean not null default false;
alter table public.health_centres add column if not exists is_directory boolean not null default false;
alter table public.health_centres add column if not exists source_ref text;
create index if not exists health_centres_directory_idx on public.health_centres (is_directory, district_id);

-- Staff can only ever see centres outside the directory.
create or replace function public.can_read_facility(fid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from public.profiles p
    join public.health_centres h on h.id = fid and not h.is_directory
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
    join public.health_centres h on h.id = fid and not h.is_directory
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
    join public.health_centres h on h.id = fid and not h.is_directory
    where p.id = auth.uid() and p.is_active and p.role = 'district_admin'
      and (p.district_id is null or h.district_id = p.district_id)
  )
$$;

drop policy if exists districts_select on public.districts;
create policy districts_select on public.districts for select to authenticated
  using (
    not is_directory and (
      exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_active
              and p.role <> 'facility_staff' and p.district_id is null)
      or id = public.current_district_id()
    )
  );
