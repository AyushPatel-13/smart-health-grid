import "server-only";
import { cache } from "react";
import { getPatientSession } from "../auth/patient-session";
import { withSystem } from "../db";

export interface CurrentPatient {
  id: string;
  patient_code: string;
  full_name: string;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  address_text: string | null;
  location_source: string | null;
}

/** Signed-in patient, or null (also when the session outlived the record). */
export const getCurrentPatient = cache(async (): Promise<CurrentPatient | null> => {
  const id = await getPatientSession();
  if (!id) return null;
  const [row] = await withSystem((q) =>
    q.query<CurrentPatient>(`select id, patient_code, full_name, latitude, longitude, phone, address_text, location_source from public.patients where id = $1`, [id]),
  );
  return row ?? null;
});
