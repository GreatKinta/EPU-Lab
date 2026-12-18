import type { IncomingMessage, RequestListener } from "node:http";

export interface CreateAppOptions {
  distDir?: string;
  apiTarget?: string;
  maxBodyBytes?: number;
  proxyTimeoutMs?: number;
  healthTimeoutMs?: number;
  enableLogging?: boolean;
}

export function normalizeIp(ip: string): string;
export function extractClientIp(
  req: Pick<IncomingMessage, "headers" | "socket"> & { ip?: string },
): string;
export function createApp(options?: CreateAppOptions): RequestListener;
