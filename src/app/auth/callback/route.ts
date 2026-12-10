import { NextResponse } from "next/server";
import { userDb } from "@/lib/supabase/server";

// Volta do login por link no e-mail ou pelo Google: troca o código pela sessão.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/";
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (code) {
    const db = await userDb();
    await db.auth.exchangeCodeForSession(code);
  }
  return NextResponse.redirect(new URL(safeNext, url.origin));
}
