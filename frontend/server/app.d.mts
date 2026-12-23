import type { IncomingMessage, RequestListener } from "node:http";

export interface RateLimitOptions {
  enabled?: boolean;
  windowMs?: number;
  authMax?: number;
  apiMax?: number;
}

export interface CreateAppOptions {
  distDir?: string;
  apiTarget?: string;
  maxBodyBytes?: number;
  e2eeMediaMaxBodyBytes?: number;
  proxyTimeoutMs?: number;
  healthTimeoutMs?: number;
  enableLogging?: boolean;
  rateLimit?: RateLimitOptions;
}

export function normalizeIp(ip: string): string;
export function extractClientIp(
  req: Pick<IncomingMessage, "headers" | "socket"> & { ip?: string },
): string;
export function createApp(options?: CreateAppOptions): RequestListener;
