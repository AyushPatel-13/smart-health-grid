-- Smart Health Grid — public sign-up accounts for patients.
--
-- A patient signs in with mobile number + password. Credentials live in their
-- own table that no API role can read: only the trusted server connection
-- touches it. Patients stay separate from platform users (profiles).

create table if not exists public.patient_accounts (
  patient_id uuid primary key references public.patients (id) on delete cascade,
  phone text not null unique check (phone ~ '^[6-9][0-9]{9}$'),
  password_hash text not null,
  created_at timestamptz not null default now(),
  password_changed_at timestamptz not null default now()
);
alter table public.patient_accounts enable row level security;
revoke all on public.patient_accounts from anon, authenticated;

-- Hosted Supabase grants new objects to its API roles by default. This app
-- never uses the anonymous API, so close it, and repeat for the API roles the
-- revokes that earlier migrations applied to PUBLIC only.
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon;
revoke execute on function public.write_audit(text, text, text, uuid, jsonb),
  public.transfer_event(uuid, text, integer, text) from authenticated;
