import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number.parseInt(process.env.PORT || "3000", 10);
const host = process.env.HOST || "0.0.0.0";
const apiTarget = process.env.API_TARGET || "http://127.0.0.1:8000";
const distDir = process.env.DIST_DIR || path.resolve(__dirname, "..", "dist");

const app = createApp({ distDir, apiTarget });
const server = http.createServer(app);

// Keep HTTP server timeouts above the 180s proxy timeout for EasyOCR / Gemini Vision calls
server.requestTimeout = 190_000;
server.headersTimeout = 65_000;
server.keepAliveTimeout = 60_000;

server.listen(port, host, () => {
  console.log(
    `[epu-lab-frontend] Node.js ${process.version} Express BFF listening on http://${host}:${port} -> REST API ${apiTarget}`,
  );
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[epu-lab-frontend] Received ${signal}, shutting down gracefully...`);
  server.close((err) => {
    if (err) {
      console.error("[epu-lab-frontend] Error during shutdown:", err);
      process.exit(1);
    }
    process.exit(0);
  });
  setTimeout(() => {
    console.warn("[epu-lab-frontend] Forced exit after shutdown timeout.");
    process.exit(1);
  }, 10_000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
