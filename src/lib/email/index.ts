import "server-only";
import { env } from "../env";
import type { Email } from "./templates";

// Envia pelo Resend (API HTTP, sem dependência extra). Sem RESEND_API_KEY,
// o e-mail só aparece no log, o que basta para desenvolvimento.
// Falha de e-mail nunca desfaz pagamento nem pedido: só registra no log.
export async function sendEmail(to: string | string[], email: Email): Promise<void> {
  const e = env();
  const recipients = (Array.isArray(to) ? to : [to]).filter(Boolean);
  if (recipients.length === 0) return;

  if (!e.RESEND_API_KEY) {
    console.info(`[email:dev] para ${recipients.join(", ")} · ${email.subject}\n${email.text}`);
    return;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${e.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: e.EMAIL_FROM, to: recipients, subject: email.subject, text: email.text }),
    });
    if (!res.ok) console.error(`[email] Resend respondeu ${res.status}: ${await res.text()}`);
  } catch (err) {
    console.error("[email] falhou", err);
  }
}

export * as templates from "./templates";
