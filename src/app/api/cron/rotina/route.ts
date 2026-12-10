import { timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { ok, route } from "@/lib/http";
import { runRoutine } from "@/lib/services/cron";

// GET /api/cron/rotina · automações (Pix vencido, encerramento de lote, avisos
// de retirada, conclusão de lote, suspensão de sócio, eventos passados).
// Chamado pela Vercel Cron ou pelo pg_cron do Supabase com
// "Authorization: Bearer <CRON_SECRET>". Ver docs/automacoes.md.
export const dynamic = "force-dynamic";

export const GET = route(async (req: Request) => {
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${env().CRON_SECRET}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new AppError("SEM_PERMISSAO");
  return ok({ executado_em: new Date().toISOString(), ...(await runRoutine()) });
});
