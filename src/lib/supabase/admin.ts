import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env } from "../env";

// Cliente com a chave de serviço: ignora as regras de acesso (RLS).
// Usar só no servidor, depois de conferir quem está pedindo a ação.
let client: SupabaseClient | null = null;

export function adminDb(): SupabaseClient {
  if (client) return client;
  const e = env();
  client = createClient(e.NEXT_PUBLIC_SUPABASE_URL, e.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
