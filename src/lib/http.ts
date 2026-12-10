import { NextResponse } from "next/server";
import type { z } from "zod";
import { AppError } from "./errors";

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init);
}

export function fail(err: unknown) {
  if (err instanceof AppError) {
    if (err.status >= 500) console.error(`[${err.code}]`, err.details ?? "");
    return NextResponse.json(
      { erro: err.code, mensagem: err.message, ...(err.status < 500 && err.details ? { detalhes: err.details } : {}) },
      { status: err.status },
    );
  }
  console.error("[ERRO_INTERNO]", err);
  return NextResponse.json(
    { erro: "ERRO_INTERNO", mensagem: "Algo deu errado do nosso lado. Tente de novo em instantes." },
    { status: 500 },
  );
}

export async function parseBody<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AppError("DADOS_INVALIDOS", "Corpo da requisição não é JSON.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(
      "DADOS_INVALIDOS",
      parsed.error.issues.map((i) => ({ campo: i.path.join("."), problema: i.message })),
    );
  }
  return parsed.data;
}

// Envolve um handler para que qualquer erro vire uma resposta JSON padronizada.
export function route<A extends unknown[]>(handler: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (err) {
      return fail(err);
    }
  };
}
