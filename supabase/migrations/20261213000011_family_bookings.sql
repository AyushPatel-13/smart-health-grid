-- Smart Health Grid — booking for another person, one booking per mobile
-- number, and an optional email on accounts.
--
-- A signed-in account holder can book for someone else by giving that
-- person's name and mobile number. The person gets their own patient record,
-- linked to the account that booked (booked_by), so the account holder can
-- see, change and cancel it. Each mobile number may hold one upcoming booking.

alter table public.patients add column if not exists booked_by uuid references public.patients (id) on delete set null;
alter table public.patients drop constraint if exists patients_registered_via_check;
alter table public.patients add constraint patients_registered_via_check
  check (registered_via in ('self', 'assisted', 'on_behalf'));
create index if not exists patients_phone_idx on public.patients (phone);
create index if not exists patients_booked_by_idx on public.patients (booked_by);

alter table public.patient_accounts add column if not exists email text
  check (email is null or (length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));
