import { hashPassword } from "../auth/password";
import { todayIST } from "../dates";
import { listMigrationFiles, readMigration } from "./backends";
import { isSeeded, seedDemoData } from "./seed";
import { ensureStaffAccounts, STAFF_EMAIL_DOMAIN } from "./staff-accounts";
import type { DbBackend } from "./types";
import { loadStateDirectory } from "./directory";
import { dailyUpkeep } from "./upkeep";
import { ensureServiceCatalog } from "../booking/catalog";

export const MIN_STAFF_PASSWORD = 10;

/**
 * Prepare a hosted Postgres (Supabase) database. Safe to run on every deploy:
 * applies migrations not applied yet, adds the fictional centres only if the
 * database is empty, and never deletes or resets anything.
 */
export async function setupHostedDatabase(backend: DbBackend, staffPassword: string, log: (m: string) => void = () => {}) {
  if (staffPassword.length < MIN_STAFF_PASSWORD) {
    throw new Error(`SHG_STAFF_PASSWORD must be set to at least ${MIN_STAFF_PASSWORD} characters.`);
  }
  await backend.transaction(async (q) => {
    await q.query(`create schema if not exists app_meta`);
    await q.query(`create table if not exists app_meta.migrations (name text primary key, applied_at timestamptz not null default now())`);
  });
  for (const file of listMigrationFiles()) {
    const ran = await backend.transaction(async (q) => {
      await q.query(`select pg_advisory_xact_lock(20261018)`);
      if ((await q.query(`select 1 from app_meta.migrations where name = $1`, [file])).length) return false;
      await q.query(readMigration(file));
      await q.query(`insert into app_meta.migrations (name) values ($1)`, [file]);
      return true;
    });
    if (ran) log(`Applied ${file}`);
  }
  const seeded = await backend.transaction((q) => isSeeded(q));
  if (!seeded) {
    await seedDemoData(backend, { staffPassword });
    log("Added the fictional centres and sample records.");
  }
  const added = await backend.transaction((q) => loadStateDirectory(q));
  if (added) log(`Added ${added} health centres from the Madhya Pradesh directory.`);
  const services = await backend.transaction((q) => ensureServiceCatalog(q));
  if (services) log(`Added ${services} more services to the health centres.`);
  const passwordHash = hashPassword(staffPassword);
  const logins = await backend.transaction((q) => ensureStaffAccounts(q, passwordHash));
  if (logins) log(`Added ${logins} district and centre staff logins.`);
  await backend.transaction(async (q) => {
    await q.query(`select set_config('timezone', 'Asia/Kolkata', true)`);
    // The sample accounts' published password must never work on a site that
    // holds real sign-ups, so the private one is applied on every run.
    await q.query(`update auth.users set encrypted_password = $1 where email like $2`, [
      passwordHash,
      `%@${STAFF_EMAIL_DOMAIN}`,
    ]);
    await dailyUpkeep(q, todayIST());
  });
}
