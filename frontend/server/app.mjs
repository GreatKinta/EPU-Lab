import path from "node:path";
import { fileURLToPath } from "node:url";
import compression from "compression";
import express from "express";
import { createProxyMiddleware } from "http-proxy-middleware";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DIST_DIR = path.resolve(__dirname, "..", "dist");
const DEFAULT_API_TARGET = "http://127.0.0.1:8000";
const DEFAULT_MAX_BODY_BYTES = 6 * 1024 * 1024; // 6 MiB (matches v1 nginx client_max_body_size)
const DEFAULT_E2EE_MEDIA_MAX_BODY_BYTES = 26 * 1024 * 1024; // 26 MiB (25 MiB encrypted video + multipart overhead)
const DEFAULT_PROXY_TIMEOUT_MS = 180_000; // 180s for EasyOCR / Gemini Vision requests
const DEFAULT_HEALTH_TIMEOUT_MS = 2_500;

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self' blob:",
  "frame-src 'self' https://sketchfab.com/models/",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const PERMISSIONS_POLICY_HEADER =
  "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()";

const AUTH_RATE_LIMIT_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/login/2fa",
  "/api/v1/auth/register",
]);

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
 * Extract the best client IP for downstream FastAPI rate limiting & security logging.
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
 * Lightweight sliding-window in-memory rate limiter for BFF defense-in-depth.
 * @param {{ windowMs: number; maxRequests: number }} cfg
 */
function createSlidingWindowLimiter({ windowMs, maxRequests }) {
  /** @type {Map<string, number[]>} */
  const buckets = new Map();
  let lastSweep = Date.now();

  return function checkLimit(key) {
    const now = Date.now();
    if (now - lastSweep > windowMs) {
      for (const [k, stamps] of buckets.entries()) {
        const recent = stamps.filter((ts) => ts > now - windowMs);
        if (recent.length === 0) buckets.delete(k);
        else buckets.set(k, recent);
      }
      lastSweep = now;
    }

    const recent = (buckets.get(key) || []).filter((ts) => ts > now - windowMs);
    if (recent.length >= maxRequests) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((recent[0] + windowMs - now) / 1000),
      );
      buckets.set(key, recent);
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }
    recent.push(now);
    buckets.set(key, recent);
    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - recent.length),
      retryAfterSeconds: 0,
    };
  };
}

/**
 * Build the Express BFF application serving the React SPA and proxying /api/* to the REST API.
 * @param {{
 *   distDir?: string;
 *   apiTarget?: string;
 *   maxBodyBytes?: number;
 *   e2eeMediaMaxBodyBytes?: number;
 *   proxyTimeoutMs?: number;
 *   healthTimeoutMs?: number;
 *   enableLogging?: boolean;
 *   rateLimit?: {
 *     enabled?: boolean;
 *     windowMs?: number;
 *     authMax?: number;
 *     apiMax?: number;
 *   };
 * }} [options]
 */
export function createApp(options = {}) {
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const apiTarget = (
    options.apiTarget ||
    process.env.API_TARGET ||
    DEFAULT_API_TARGET
  ).replace(/\/+$/, "");
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  const e2eeMediaMaxBodyBytes =
    options.e2eeMediaMaxBodyBytes ?? DEFAULT_E2EE_MEDIA_MAX_BODY_BYTES;
  const proxyTimeoutMs = options.proxyTimeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS;
  const healthTimeoutMs = options.healthTimeoutMs ?? DEFAULT_HEALTH_TIMEOUT_MS;
  const enableLogging =
    options.enableLogging ?? process.env.NODE_ENV !== "test";
  const rateLimitEnabled = options.rateLimit?.enabled ?? true;
  const rateWindowMs = options.rateLimit?.windowMs ?? 60_000;
  const authRateMax = options.rateLimit?.authMax ?? 25;
  const apiRateMax = options.rateLimit?.apiMax ?? 300;
  const authLimiter = createSlidingWindowLimiter({
    windowMs: rateWindowMs,
    maxRequests: authRateMax,
  });
  const apiLimiter = createSlidingWindowLimiter({
    windowMs: rateWindowMs,
    maxRequests: apiRateMax,
  });

  const startedAt = Date.now();
  // One ring per process. No IPs, routes or credentials are retained here.
  const minuteCounters = Array.from({ length: 12 }, () => ({
    minute: -1,
    requests: 0,
    limited: 0,
  }));
  function minuteBucket(minute) {
    const entry = minuteCounters[minute % minuteCounters.length];
    if (entry.minute !== minute)
      Object.assign(entry, { minute, requests: 0, limited: 0 });
    return entry;
  }
  function traffic() {
    const now = Math.floor(Date.now() / 60000);
    return JSON.stringify({
      enabled: rateLimitEnabled,
      windowMs: rateWindowMs,
      auth: authRateMax,
      api: apiRateMax,
      startedAt,
      minutes: Array.from({ length: 12 }, (_, i) => {
        const minute = now - 11 + i;
        const entry = minuteCounters[minute % 12];
        return [
          minute,
          entry.minute === minute ? entry.requests : 0,
          entry.minute === minute ? entry.limited : 0,
        ];
      }),
    });
  }
  const indexHtmlPath = path.join(distDir, "index.html");

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);

  // Defense-in-depth HTTP security headers for all responses
  app.use((req, res, next) => {
    res.setHeader("Content-Security-Policy", CSP_HEADER);
    res.setHeader("Permissions-Policy", PERMISSIONS_POLICY_HEADER);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    const forwardedProto = String(req.headers["x-forwarded-proto"] || "")
      .split(",")[0]
      .trim()
      .toLowerCase();
    if (req.secure || forwardedProto === "https") {
      res.setHeader(
        "Strict-Transport-Security",
        "max-age=31536000; includeSubDomains",
      );
    }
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

  // Non-sensitive runtime metadata endpoint for architecture & security verification
  app.get("/bff/info", (_req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json({
      service: "epu-lab-frontend",
      architecture: "nodejs-bff-rest-api",
      frontend_runtime: "Node.js + Express BFF",
      node_version: process.version,
      backend_type: "FastAPI REST API",
      api_prefix: "/api/v1",
      security_headers: [
        "Content-Security-Policy",
        "Strict-Transport-Security",
        "Permissions-Policy",
        "X-Frame-Options",
        "X-Content-Type-Options",
        "Referrer-Policy",
      ],
      bff_rate_limit: rateLimitEnabled,
    });
  });

  // BFF-level sliding-window rate limiting, X-Real-IP forwarding, + 6 MiB upload guard
  app.use("/api", (req, res, next) => {
    const clientIp = extractClientIp(req);
    // Set X-Real-IP on req.headers BEFORE http-proxy runs so Expect: 100-continue clients still forward IP
    req.headers["x-real-ip"] = clientIp;

    const counts = minuteBucket(Math.floor(Date.now() / 60000));
    counts.requests++;
    if (rateLimitEnabled) {
      const fullPath = req.originalUrl.split("?")[0];
      const isAuthSensitive =
        req.method === "POST" && AUTH_RATE_LIMIT_PATHS.has(fullPath);
      const limitMax = isAuthSensitive ? authRateMax : apiRateMax;
      const result = isAuthSensitive
        ? authLimiter(clientIp)
        : apiLimiter(clientIp);
      res.setHeader("X-RateLimit-Limit", String(limitMax));
      res.setHeader("X-RateLimit-Remaining", String(result.remaining));
      if (!result.allowed) {
        counts.limited++;
        res.setHeader("Retry-After", String(result.retryAfterSeconds));
        res.status(429).json({
          code: "RATE_LIMIT",
          message:
            "Quá nhiều yêu cầu từ địa chỉ của bạn, vui lòng thử lại sau.",
          detail: "Quá nhiều yêu cầu từ địa chỉ của bạn, vui lòng thử lại sau.",
        });
        return;
      }
    }

    const rawLength = req.headers["content-length"];
    if (rawLength !== undefined) {
      const length = Number(
        Array.isArray(rawLength) ? rawLength[0] : rawLength,
      );
      const pathOnly = req.originalUrl.split("?")[0];
      const effectiveLimit =
        req.method === "POST" && pathOnly === "/api/v1/e2ee/media"
          ? e2eeMediaMaxBodyBytes
          : maxBodyBytes;
      if (Number.isFinite(length) && length > effectiveLimit) {
        res.status(413).json({
          detail: `Kích thước tệp tải lên vượt quá giới hạn ${Math.round(effectiveLimit / (1024 * 1024))} MB.`,
          code: "PAYLOAD_TOO_LARGE",
        });
        return;
      }
    }
    next();
  });

  // Streaming reverse proxy for all /api/* REST calls (JSON, multipart uploads, binary images, XLSX, cookies)
  app.use(
    createProxyMiddleware({
      target: apiTarget,
      pathFilter: (pathname) =>
        pathname === "/api" || pathname.startsWith("/api/"),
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
        proxyRes(upstream, req) {
          delete upstream.headers["x-epu-traffic"];
          // Share aggregate counters only after FastAPI's Admin dependency succeeds.
          if (
            req.method === "GET" &&
            req.originalUrl.split("?")[0] === "/api/v1/security/overview" &&
            upstream.statusCode === 200
          ) {
            upstream.headers["cache-control"] = "no-store";
            upstream.headers["x-epu-traffic"] = traffic();
          }
        },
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
    res
      .status(404)
      .json({ detail: "Không tìm thấy tài nguyên.", code: "NOT_FOUND" });
  });

  return app;
}
