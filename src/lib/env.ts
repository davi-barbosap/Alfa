import { z } from "zod";

// Variáveis de ambiente lidas uma vez e validadas. Um erro aqui aparece
// no primeiro acesso, com o nome da variável que falta.
const schema = z.object({
  NEXT_PUBLIC_SITE_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  PAYMENT_PROVIDER: z.enum(["teste"]).default("teste"),
  PAYMENT_WEBHOOK_SECRET: z.string().min(16),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Alfa Adrenérgica <nao-responda@exemplo.com.br>"),
  CRON_SECRET: z.string().min(16),
  MEMBER_CARD_SECRET: z.string().min(16),
  PIX_EXPIRATION_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),
  MEMBER_GRACE_DAYS: z.coerce.number().int().min(0).max(60).default(7),
  PICKUP_DEADLINE_DAYS: z.coerce.number().int().min(1).max(180).default(30),
  SHIPPING_FLAT_CENTS: z.coerce.number().int().min(0).default(2500),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Variáveis de ambiente inválidas ou ausentes: ${missing}`);
  }
  cached = parsed.data;
  return cached;
}
