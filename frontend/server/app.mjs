import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import express from "express";
import { createProxyMiddleware } from "http-proxy-middleware";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, "..", "dist");
const DEFAULT_API_TARGET = "http://127.0.0.1:8000";
const DEFAULT_MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MiB (matches v1 nginx client_max_body_size)
const DEFAULT_PROXY_TIMEOUT_MS = 180_000; // 180s for EasyOCR / Gemini Vision requests
const DEFAULT_HEALTH_TIMEOUT_MS = 2_500;

/**
 * Strip IPv4-mapped IPv6 prefix (::ffff:) from an IP string.
 * @param {string} ip
 * @returns {string}
 */
export function normalizeIp(ip) {
  const trimmed = String(ip || "").trim();
  if (trimmed.startsWith("::ffff:")) {
    return trimmed.slice(7);
  }
  return trimmed || "127.0.0.1";
}

/**
 * Extract the best client IP for downstream FastAPI rate limiting.
 * Priority: CF-Connecting-IP (Cloudflare Tunnel) -> X-Real-IP -> first X-Forwarded-For -> req.ip.
 * @param {import("express").Request} req
 * @returns {string}
 */
export function extractClientIp(req) {
  const cfHeader = req.headers["cf-connecting-ip"];
  const cfIp = Array.isArray(cfHeader) ? cfHeader[0] : cfHeader;
  if (cfIp && cfIp.trim()) {
    return normalizeIp(cfIp);
  }

  const realHeader = req.headers["x-real-ip"];
  const realIp = Array.isArray(realHeader) ? realHeader[0] : realHeader;
  if (realIp && realIp.trim()) {
    return normalizeIp(realIp);
  }

  const fwdHeader = req.headers["x-forwarded-for"];
  const fwdRaw = Array.isArray(fwdHeader) ? fwdHeader[0] : fwdHeader;
  const fwdFirst = fwdRaw?.split(",")[0]?.trim();
  if (fwdFirst) {
    return normalizeIp(fwdFirst);
  }

  return normalizeIp(req.ip || req.socket?.remoteAddress || "127.0.0.1");
}

/**
 * Build the Express BFF application serving the React SPA and proxying /api/* to the REST API.
 * @param {{
 *   distDir?: string;
 *   apiTarget?: string;
 *   maxBodyBytes?: number;
 *   proxyTimeoutMs?: number;
 *   healthTimeoutMs?: number;
 *   enableLogging?: boolean;
 * }} [options]
 */
export function createApp(options = {}) {
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const apiTarget = (options.apiTarget || process.env.API_TARGET || DEFAULT_API_TARGET).replace(
    /\/+$/,
    "",
  );
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const proxyTimeoutMs = options.proxyTimeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS;
  const healthTimeoutMs = options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const enableLogging = options.enableLogging ?? process.env.NODE_ENV !== "test";
  const startedAt = Date.now();
  const indexHtmlPath = path.join(distDir, "index.html");

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  // Baseline security headers for all responses
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    next();
  });

  // Compact request logging
  if (enableLogging) {
    app.use((req, res, next) => {
      const start = process.hrtime.bigint();
      res.on("finish", () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const pathOnly = req.originalUrl.split("?")[0];
        console.log(
          `${req.method} ${pathOnly} ${res.statusCode} ${durationMs.toFixed(1)}ms`,
        );
      });
      next();
    });
  }

  // Gzip/deflate compression for compressible text/JSON/JS/CSS responses
  app.use(compression());

  // Node.js BFF healthcheck (probes backend REST API /api/v1/ready)
  app.get("/healthz", async (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const uptimeSeconds = Math.floor((Date.now() - startedAt) / 1000);
    let backendOk = false;
    try {
      const response = await fetch(`${apiTarget}/api/v1/ready`, {
        method: "GET",
        signal: AbortSignal.timeout(healthTimeoutMs),
      });
      backendOk = response.ok;
    } catch {
      backendOk = false;
    }

    const payload = {
      status: backendOk ? "ok" : "degraded",
      runtime: "nodejs-express",
      node: process.version,
      backend: backendOk ? "ok" : "unavailable",
      uptime_seconds: uptimeSeconds,
    };
    res.status(backendOk ? 200 : 503).json(payload);
  });

  // Non-sensitive runtime metadata endpoint for architecture verification
  app.get("/bff/info", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      service: "epu-lab-frontend",
      architecture: "nodejs-bff-rest-api",
      frontend_runtime: "Node.js + Express BFF",
      node_version: process.version,
      backend_type: "FastAPI REST API",
      api_prefix: "/api/v1",
    });
  });

  // Guard upload payload size before streaming to REST API
  app.use("/api", (req, res, next) => {
    const rawLength = req.headers["content-length"];
    if (rawLength !== undefined) {
      const length = Number(Array.isArray(rawLength) ? rawLength[0] : rawLength);
      if (Number.isFinite(length) && length > maxBodyBytes) {
        res.status(413).json({
          detail: `Kích thước tệp tải lên vượt quá giới hạn ${Math.round(maxBodyBytes / (1024 * 1024))} MB.`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }
    }
    next();
  });

  // Streaming reverse proxy for all /api/* REST calls (JSON, multipart uploads, binary images, XLSX)
  app.use(
    createProxyMiddleware({
      target: apiTarget,
      pathFilter: (pathname) => pathname === "/api" || pathname.startsWith("/api/"),
      changeOrigin: false,
      xfwd: true,
      proxyTimeout: proxyTimeoutMs,
      timeout: proxyTimeoutMs,
      logger: {
        info: () => {},
        warn: (...args) => {
          if (enableLogging) console.warn("[bff-proxy]", ...args);
        },
        error: (...args) => {
          if (enableLogging) console.error("[bff-proxy]", ...args);
        },
      },
      on: {
        proxyReq(proxyReq, req) {
          proxyReq.setHeader("X-Real-IP", extractClientIp(req));
        },
        error(_err, _req, res) {
          if ("headersSent" in res && !res.headersSent) {
            res.writeHead(502, {
              "Content-Type": "application/json; charset=utf-8",
              "Cache-Control": "no-store",
            });
            res.end(
              JSON.stringify({
                detail: "Backend REST API tạm thời không phản hồi.",
                code: "BAD_GATEWAY",
              }),
            );
          }
        },
      },
    }),
  );

  // Immutable static assets built by Vite (/assets/*)
  app.use(
    "/assets",
    express.static(path.join(distDir, "assets"), {
      immutable: true,
      maxAge: "1y",
    }),
  );
  app.use("/assets", (_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send("Asset not found");
  });

  // Root static files in dist/ (index.html gets no-cache)
  app.use(
    express.static(distDir, {
      index: "index.html",
      setHeaders(res, filePath) {
        if (path.basename(filePath) === "index.html") {
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    }),
  );

  // SPA fallback for client-side React Router routes (Express 4 & 5 safe)
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    if (req.path === "/api" || req.path.startsWith("/api/")) {
      next();
      return;
    }
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(indexHtmlPath, (err) => {
      if (err) {
        next(err);
      }
    });
  });

  // Final JSON 404 fallback for unmatched non-GET methods
  app.use((_req, res) => {
    res.status(404).json({ detail: "Không tìm thấy tài nguyên.", code: "NOT_FOUND" });
  });

  return app;
}
