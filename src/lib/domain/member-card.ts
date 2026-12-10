import { createHmac, timingSafeEqual } from "node:crypto";

// Carteirinha digital: o QR code carrega um token assinado que parceiros do
// clube de benefícios conferem em /api/socio/verificar/<token>.
// O token expira (padrão 24 h); a área do sócio gera um novo a cada acesso,
// então um print antigo da carteirinha deixa de valer.

export interface CardClaims {
  sub: string; // id da assinatura
  n: number; // número do sócio
  exp: number; // unix, segundos
}

function b64url(buf: Buffer | string) {
  return Buffer.from(buf).toString("base64url");
}

export function signCard(claims: Omit<CardClaims, "exp">, secret: string, ttlSeconds = 24 * 3600, now = Date.now()): string {
  const payload = b64url(JSON.stringify({ ...claims, exp: Math.floor(now / 1000) + ttlSeconds }));
  const mac = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${mac}`;
}

export function verifyCard(token: string, secret: string, now = Date.now()): CardClaims | null {
  const [payload, mac] = token.split(".");
  if (!payload || !mac) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let given: Buffer;
  try {
    given = Buffer.from(mac, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as CardClaims;
    if (typeof claims.sub !== "string" || typeof claims.n !== "number" || typeof claims.exp !== "number") return null;
    if (claims.exp * 1000 < now) return null;
    return claims;
  } catch {
    return null;
  }
}
