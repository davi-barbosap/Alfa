import "server-only";
import type { User } from "@supabase/supabase-js";
import { AppError } from "./errors";
import { adminDb } from "./supabase/admin";
import { userDb } from "./supabase/server";

export type StaffRole = "produtos" | "patrimonio" | "eventos_marketing" | "financeiro" | "admin";

export interface Person {
  id: string;
  auth_user_id: string | null;
  name: string;
  email: string;
  whatsapp: string | null;
  period: number | null;
  cpf: string | null;
  marketing_opt_in: boolean;
}

export interface Session {
  user: User;
  person: Person;
  roles: StaffRole[];
  aal: "aal1" | "aal2" | null;
}

// Perfis que exigem verificação em duas etapas (escopo técnico, Segurança).
const MFA_ROLES: StaffRole[] = ["admin", "financeiro"];

// Liga o usuário do Supabase Auth a uma "pessoa". Se a pessoa já existe pelo
// e-mail (ex.: comprou no plantão), a conta é ligada a ela.
export async function ensurePerson(user: User): Promise<Person> {
  const db = adminDb();
  const { data: linked } = await db.from("people").select("*").eq("auth_user_id", user.id).maybeSingle();
  if (linked) return linked as Person;

  const email = (user.email ?? "").toLowerCase();
  if (!email) throw new AppError("NAO_AUTENTICADO");

  const { data: byEmail } = await db.from("people").select("*").ilike("email", email).maybeSingle();
  if (byEmail && !byEmail.auth_user_id) {
    const { data, error } = await db.from("people").update({ auth_user_id: user.id }).eq("id", byEmail.id).select("*").single();
    if (error) throw new AppError("ERRO_INTERNO", error.message);
    return data as Person;
  }

  const meta = user.user_metadata ?? {};
  const name = String(meta.full_name ?? meta.name ?? email.split("@")[0] ?? "Aluno").slice(0, 120);
  const { data, error } = await db
    .from("people")
    .insert({ auth_user_id: user.id, email, name: name.length >= 2 ? name : "Aluno" })
    .select("*")
    .single();
  if (error) throw new AppError("ERRO_INTERNO", error.message);
  return data as Person;
}

export async function getSession(): Promise<Session | null> {
  const supabase = await userDb();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return null;
  const person = await ensurePerson(data.user);
  const { data: roles } = await adminDb().from("staff_roles").select("role").eq("person_id", person.id);
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  return {
    user: data.user,
    person,
    roles: (roles ?? []).map((r: { role: StaffRole }) => r.role),
    aal: (aal?.currentLevel as Session["aal"]) ?? null,
  };
}

export async function requireUser(): Promise<Session> {
  const s = await getSession();
  if (!s) throw new AppError("NAO_AUTENTICADO");
  return s;
}

export function hasRole(session: Session, ...allowed: StaffRole[]): boolean {
  return session.roles.includes("admin") || session.roles.some((r) => allowed.includes(r));
}

// Exige um dos perfis. Admin e financeiro precisam da verificação em duas etapas.
export async function requireStaff(...allowed: StaffRole[]): Promise<Session> {
  const s = await requireUser();
  if (!hasRole(s, ...allowed)) throw new AppError("SEM_PERMISSAO");
  if (s.roles.some((r) => MFA_ROLES.includes(r)) && s.aal !== "aal2") throw new AppError("MFA_OBRIGATORIO");
  return s;
}
