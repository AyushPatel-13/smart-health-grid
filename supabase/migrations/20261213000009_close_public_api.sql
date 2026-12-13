-- Smart Health Grid — close the database API to the public.
--
-- PostgreSQL grants EXECUTE on new functions to PUBLIC, and the "anon" role
-- inherits that grant, so revoking from anon alone (migration 8) is not
-- enough. This app reaches the database only through its own server
-- connection; nothing should be callable without signing in. Functions are
-- re-granted to "authenticated", the role the server switches to for staff.

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
  loop
    execute format('revoke execute on function %s from public', f.sig);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke execute on function %s from anon', f.sig);
    end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- Keep the two internal helpers private, as migration 8 intended.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke execute on function public.write_audit(text, text, text, uuid, jsonb),
      public.transfer_event(uuid, text, integer, text) from authenticated;
  end if;
end $$;

-- Functions added later should not become public by default either.
alter default privileges in schema public revoke execute on functions from public;
