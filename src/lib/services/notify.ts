import "server-only";
import type { StaffRole } from "../auth";
import { sendEmail } from "../email";
import type { Email } from "../email/templates";
import { adminDb } from "../supabase/admin";

// E-mails de quem tem um perfil na diretoria (admin não recebe tudo, só o próprio perfil).
export async function staffEmails(role: StaffRole): Promise<string[]> {
  const { data, error } = await adminDb()
    .from("staff_roles")
    .select("people(email, anonymized_at)")
    .eq("role", role);
  if (error) {
    console.error("[notify] falhou ao buscar diretoria", error.message);
    return [];
  }
  const rows = (data ?? []) as unknown as { people: { email: string; anonymized_at: string | null } | null }[];
  return rows
    .map((r) => r.people)
    .filter((p): p is { email: string; anonymized_at: null } => !!p && !p.anonymized_at)
    .map((p) => p.email);
}

export async function notifyStaff(roles: StaffRole[], email: Email) {
  const all = new Set<string>();
  for (const r of roles) for (const e of await staffEmails(r)) all.add(e);
  await sendEmail([...all], email);
}
