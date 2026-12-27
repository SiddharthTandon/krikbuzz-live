import { existsSync } from "node:fs";
import path from "node:path";
import express from "express";
import type { Ctx } from "./context";
import { errorHandler } from "./lib/http";
import { apiRouter } from "./routes/api";

export function createApp(ctx: Ctx, extra?: (app: express.Express) => void) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "DENY");
    next();
  });

  extra?.(app);
  app.use("/api", express.json({ limit: "16kb" }), apiRouter(ctx));

  // The built React app, served from the same origin as /api and /ws.
  const dir = path.resolve(ctx.config.clientDir);
  if (existsSync(path.join(dir, "index.html"))) {
    app.use(
      express.static(dir, {
        index: false,
        setHeaders(res, file) {
          if (/[\\/]assets[\\/]/.test(file)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          else res.setHeader("Cache-Control", "no-cache");
        },
      }),
    );
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api") || req.path === "/ws") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(dir, "index.html"));
    });
  }

  app.use(errorHandler);
  return app;
}
