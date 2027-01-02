// @vitest-environment node
import http from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp, normalizeIp } from "../server/app.mjs";

const SAMPLE_JPEG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff,
  0xd9,
]);

async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  return (server.address() as AddressInfo).port;
}

async function closeServer(server: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe("Node.js Express BFF server", () => {
  let tmpDistDir = "";
  let backendServer: http.Server;
  let bffServer: http.Server;
  let bffBaseUrl = "";
  let backendReady = true;

  beforeAll(async () => {
    tmpDistDir = await fs.mkdtemp(path.join(os.tmpdir(), "epulab-bff-dist-"));
    await fs.mkdir(path.join(tmpDistDir, "assets"), { recursive: true });
    await fs.writeFile(
      path.join(tmpDistDir, "index.html"),
      "<!doctype html><html><body><div id='root'>EPU Lab SPA</div></body></html>",
      "utf8",
    );
    await fs.writeFile(
      path.join(tmpDistDir, "assets", "app.js"),
      "console.log('epu-lab-asset');",
      "utf8",
    );

    backendServer = http.createServer(async (req, res) => {
      const url = req.url || "/";

      if (url.startsWith("/api/v1/security/overview")) {
        res.writeHead(req.headers.authorization === "test-admin" ? 200 : 403, {
          "content-type": "application/json",
        });
        res.end("{}");
        return;
      }
      if (url === "/api/v1/ready") {
        res.writeHead(backendReady ? 200 : 503, {
          "Content-Type": "application/json",
        });
        res.end(
          JSON.stringify({ status: backendReady ? "ready" : "not_ready" }),
        );
        return;
      }

      if (url.startsWith("/api/v1/equipment/img/photo")) {
        res.writeHead(200, { "Content-Type": "image/jpeg" });
        res.end(SAMPLE_JPEG);
        return;
      }

      if (url.startsWith("/api/v1/equipment")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            receivedUrl: url,
            authorization: req.headers["authorization"] || null,
            xRealIp: req.headers["x-real-ip"] || null,
          }),
        );
        return;
      }

      if (url === "/api/v1/ai/scan/equipment" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = Buffer.concat(chunks);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            contentType: req.headers["content-type"] || "",
            bytesReceived: body.length,
            containsFilename: body.toString("utf8").includes("esp32.jpg"),
          }),
        );
        return;
      }

      if (url === "/api/v1/e2ee/media" && req.method === "POST") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }
        const body = Buffer.concat(chunks);
        res.writeHead(201, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ bytesReceived: body.length }));
        return;
      }

      if (url === "/api/v1/auth/login" && req.method === "POST") {
        res.writeHead(200, {
          "Content-Type": "application/json",
          "Set-Cookie": [
            "epulab_refresh=secret-opaque; HttpOnly; Path=/api/v1/auth; SameSite=Lax",
            "epulab_csrf=csrf-token-123; Path=/; SameSite=Lax",
          ],
        });
        res.end(
          JSON.stringify({
            ok: true,
            cookieReceived: req.headers["cookie"] || "",
          }),
        );
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ detail: "Not found" }));
    });

    const backendPort = await listen(backendServer);
    const app = createApp({
      distDir: tmpDistDir,
      apiTarget: `http://127.0.0.1:${backendPort}`,
      maxBodyBytes: 1024, // 1 KiB for deterministic 413 testing
      e2eeMediaMaxBodyBytes: 4096, // 4 KiB dedicated limit for E2EE encrypted media
      enableLogging: false,
    });
    bffServer = http.createServer(app);
    const bffPort = await listen(bffServer);
    bffBaseUrl = `http://127.0.0.1:${bffPort}`;
  });

  afterAll(async () => {
    await closeServer(bffServer);
    await closeServer(backendServer);
    if (tmpDistDir) {
      await fs.rm(tmpDistDir, { recursive: true, force: true });
    }
  });

  it("normalizes IPv4-mapped IPv6 addresses", () => {
    expect(normalizeIp("::ffff:203.0.113.10")).toBe("203.0.113.10");
    expect(normalizeIp("198.51.100.7")).toBe("198.51.100.7");
    expect(normalizeIp("")).toBe("127.0.0.1");
  });

  it("reports 200 on /healthz when REST API is ready and 503 when degraded", async () => {
    backendReady = true;
    const okRes = await fetch(`${bffBaseUrl}/healthz`);
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    const okBody = await okRes.json();
    expect(okBody.status).toBe("ok");
    expect(okBody.runtime).toBe("nodejs-express");
    expect(okBody.backend).toBe("ok");

    backendReady = false;
    const badRes = await fetch(`${bffBaseUrl}/healthz`);
    expect(badRes.status).toBe(503);
    const badBody = await badRes.json();
    expect(badBody.status).toBe("degraded");
    expect(badBody.backend).toBe("unavailable");
    backendReady = true;
  });

  it("exposes safe runtime architecture info on /bff/info", async () => {
    const res = await fetch(`${bffBaseUrl}/bff/info`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-powered-by")).toBeNull();
    const data = await res.json();
    expect(data).toMatchObject({
      service: "epu-lab-frontend",
      architecture: "nodejs-bff-rest-api",
      frontend_runtime: "Node.js + Express BFF",
      backend_type: "FastAPI REST API",
      api_prefix: "/api/v1",
    });
  });

  it("proxies JSON REST calls with query params, Authorization, and Cloudflare client IP", async () => {
    const res = await fetch(`${bffBaseUrl}/api/v1/equipment?page=2&q=esp32`, {
      headers: {
        Authorization: "Bearer test-jwt-token",
        "CF-Connecting-IP": "::ffff:198.51.100.42",
      },
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({
      receivedUrl: "/api/v1/equipment?page=2&q=esp32",
      authorization: "Bearer test-jwt-token",
      xRealIp: "198.51.100.42",
    });
  });

  it("streams binary image responses without corruption", async () => {
    const res = await fetch(`${bffBaseUrl}/api/v1/equipment/img/photo`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const received = Buffer.from(await res.arrayBuffer());
    expect(received.equals(SAMPLE_JPEG)).toBe(true);
  });

  it("streams multipart uploads and rejects oversized requests with 413 JSON", async () => {
    const form = new FormData();
    form.append(
      "file",
      new Blob([SAMPLE_JPEG], { type: "image/jpeg" }),
      "esp32.jpg",
    );
    const uploadRes = await fetch(`${bffBaseUrl}/api/v1/ai/scan/equipment`, {
      method: "POST",
      body: form,
    });
    expect(uploadRes.status).toBe(200);
    const uploadBody = await uploadRes.json();
    expect(uploadBody.contentType).toContain("multipart/form-data");
    expect(uploadBody.containsFilename).toBe(true);
    expect(uploadBody.bytesReceived).toBeGreaterThan(SAMPLE_JPEG.length);

    const oversizedRes = await fetch(`${bffBaseUrl}/api/v1/ai/scan/equipment`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: "x".repeat(2048),
    });
    expect(oversizedRes.status).toBe(413);
    const oversizedBody = await oversizedRes.json();
    expect(oversizedBody.code).toBe("PAYLOAD_TOO_LARGE");

    // E2EE encrypted video media route allows larger payloads up to e2eeMediaMaxBodyBytes
    const e2eeOk = await fetch(`${bffBaseUrl}/api/v1/e2ee/media`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: "x".repeat(2048),
    });
    expect(e2eeOk.status).toBe(201);
    const e2eeTooBig = await fetch(`${bffBaseUrl}/api/v1/e2ee/media`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: "x".repeat(5000),
    });
    expect(e2eeTooBig.status).toBe(413);
  });

  it("serves immutable assets, returns 404 for missing assets, and falls back to SPA with security headers", async () => {
    const assetRes = await fetch(`${bffBaseUrl}/assets/app.js`);
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get("cache-control")).toContain("immutable");
    expect(assetRes.headers.get("x-content-type-options")).toBe("nosniff");
    expect(assetRes.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(assetRes.headers.get("referrer-policy")).toBe(
      "strict-origin-when-cross-origin",
    );

    const missingAssetRes = await fetch(
      `${bffBaseUrl}/assets/does-not-exist.js`,
    );
    expect(missingAssetRes.status).toBe(404);

    const spaRes = await fetch(`${bffBaseUrl}/loans/abc-123`);
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get("cache-control")).toBe("no-cache");
    const html = await spaRes.text();
    expect(html).toContain("EPU Lab SPA");
  });

  it("returns 502 JSON when backend REST API is unreachable", async () => {
    const deadServer = http.createServer();
    const unusedPort = await listen(deadServer);
    await closeServer(deadServer);

    const degradedApp = createApp({
      distDir: tmpDistDir,
      apiTarget: `http://127.0.0.1:${unusedPort}`,
      healthTimeoutMs: 500,
      enableLogging: false,
    });
    const tempServer = http.createServer(degradedApp);
    const tempPort = await listen(tempServer);
    try {
      const proxyRes = await fetch(
        `http://127.0.0.1:${tempPort}/api/v1/equipment`,
      );
      expect(proxyRes.status).toBe(502);
      const body = await proxyRes.json();
      expect(body.code).toBe("BAD_GATEWAY");

      const healthRes = await fetch(`http://127.0.0.1:${tempPort}/healthz`);
      expect(healthRes.status).toBe(503);
    } finally {
      await closeServer(tempServer);
    }
  });

  it("sets CSP, Permissions-Policy, conditional HSTS on HTTPS, and forwards Set-Cookie/Cookie", async () => {
    const httpRes = await fetch(`${bffBaseUrl}/`);
    expect(httpRes.headers.get("content-security-policy")).toContain(
      "script-src 'self'",
    );
    expect(httpRes.headers.get("content-security-policy")).toContain(
      "object-src 'none'",
    );
    expect(httpRes.headers.get("content-security-policy")).toContain(
      "frame-src 'self' https://sketchfab.com/models/;",
    );
    expect(httpRes.headers.get("permissions-policy")).toContain(
      "camera=(self)",
    );
    expect(httpRes.headers.get("strict-transport-security")).toBeNull();

    const httpsRes = await fetch(`${bffBaseUrl}/`, {
      headers: { "X-Forwarded-Proto": "https" },
    });
    expect(httpsRes.headers.get("strict-transport-security")).toContain(
      "max-age=31536000",
    );

    const loginRes = await fetch(`${bffBaseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: "epulab_csrf=csrf-token-123",
      },
      body: JSON.stringify({}),
    });
    expect(loginRes.status).toBe(200);
    const setCookies = loginRes.headers.getSetCookie();
    expect(
      setCookies.some(
        (c) => c.includes("epulab_refresh=") && c.includes("HttpOnly"),
      ),
    ).toBe(true);
    expect(setCookies.some((c) => c.includes("epulab_csrf="))).toBe(true);
    const body = await loginRes.json();
    expect(body.cookieReceived).toContain("epulab_csrf=csrf-token-123");
  });

  it("enforces BFF sliding-window rate limits with 429 and Retry-After", async () => {
    const limitedApp = createApp({
      distDir: tmpDistDir,
      apiTarget: `http://127.0.0.1:${(backendServer.address() as AddressInfo).port}`,
      enableLogging: false,
      rateLimit: { enabled: true, windowMs: 60_000, authMax: 2, apiMax: 10 },
    });
    const tempServer = http.createServer(limitedApp);
    const tempPort = await listen(tempServer);
    try {
      for (let i = 0; i < 2; i++) {
        const ok = await fetch(
          `http://127.0.0.1:${tempPort}/api/v1/auth/login`,
          {
            method: "POST",
            headers: { "CF-Connecting-IP": "198.51.100.77" },
          },
        );
        expect(ok.status).toBe(200);
        expect(ok.headers.get("x-ratelimit-limit")).toBe("2");
      }
      const blocked = await fetch(
        `http://127.0.0.1:${tempPort}/api/v1/auth/login`,
        {
          method: "POST",
          headers: { "CF-Connecting-IP": "198.51.100.77" },
        },
      );
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThanOrEqual(
        1,
      );
      const data = await blocked.json();
      expect(data.code).toBe("RATE_LIMIT");
      const url = "http://127.0.0.1:" + tempPort + "/api/v1/security/overview";
      const denied = await fetch(url);
      expect(denied.headers.get("x-epu-traffic")).toBeNull();
      const response = await fetch(url, {
        headers: { Authorization: "test-admin" },
      });
      const stats = JSON.parse(response.headers.get("x-epu-traffic")!);
      expect(stats.minutes).toHaveLength(12);
      expect(
        stats.minutes.reduce((sum: number, x: number[]) => sum + x[2], 0),
      ).toBe(1);
      expect(stats.auth).toBe(2);
      expect(response.headers.get("cache-control")).toBe("no-store");
    } finally {
      await closeServer(tempServer);
    }
  });
});
