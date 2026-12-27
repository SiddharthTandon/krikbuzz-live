import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodType } from "zod";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string, public extra?: Record<string, unknown>) {
    super(message ?? code);
  }
}

export function parse<T>(schema: ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) {
    throw new HttpError(400, "invalid_input", r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; "));
  }
  return r.data;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message, ...err.extra });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: "invalid_input", message: err.message });
    return;
  }
  if ((err as { code?: string })?.code === "23503" && /user_id/.test(String((err as { detail?: string; message?: string }).detail ?? (err as Error).message))) {
    // A valid token for a user that no longer exists (e.g. the database was reset).
    res.status(401).json({ error: "invalid_token", message: "Your account no longer exists. Log in again." });
    return;
  }
  if ((err as { type?: string })?.type === "entity.parse.failed") {
    res.status(400).json({ error: "invalid_json", message: "Body must be valid JSON" });
    return;
  }
  console.error("[http]", err);
  res.status(500).json({ error: "internal", message: "Something went wrong" });
}
