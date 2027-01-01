import type { User } from "./types";

let accessToken: string | null = null;
let inflightRefresh: Promise<{
  access_token: string;
  user: User;
} | null> | null = null;

export function setToken(value: string | null) {
  accessToken = value;
}

export function getCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split(";")
    .map((c) => c.trim())
    .find((c) => c.startsWith("epulab_csrf="));
  return match ? decodeURIComponent(match.slice("epulab_csrf=".length)) : null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export async function refreshAuthSession(): Promise<{
  access_token: string;
  user: User;
} | null> {
  const csrf = getCsrfToken();
  if (!csrf) return null;
  if (!inflightRefresh) {
    inflightRefresh = (async () => {
      try {
        const res = await fetch("/api/v1/auth/refresh", {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "X-CSRF-Token": csrf,
            "X-Requested-With": "XMLHttpRequest",
          },
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {
          access_token: string;
          user: User;
        };
        accessToken = data.access_token;
        window.dispatchEvent(
          new CustomEvent("auth-refreshed", { detail: data.user }),
        );
        return data;
      } catch {
        return null;
      } finally {
        inflightRefresh = null;
      }
    })();
  }
  return inflightRefresh;
}

const NO_REFRESH_PATHS = new Set([
  "/auth/login",
  "/auth/login/2fa",
  "/auth/register",
  "/auth/refresh",
  "/auth/logout",
]);

export async function request(
  path: string,
  options: RequestInit = {},
  allowRetry = true,
): Promise<Response> {
  const headers = new Headers(options.headers);
  const role = sessionStorage.getItem("lab-role");
  if (role && !path.startsWith("/auth/") && path !== "/lab/roles")
    headers.set("X-Lab-Role", role);
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const method = (options.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    headers.set("X-Requested-With", "XMLHttpRequest");
    const csrf = getCsrfToken();
    if (csrf && !headers.has("X-CSRF-Token")) {
      headers.set("X-CSRF-Token", csrf);
    }
  }
  const response = await fetch(`/api/v1${path}`, {
    ...options,
    credentials: "same-origin",
    headers,
  });
  if (!response.ok) {
    if (
      response.status === 401 &&
      allowRetry &&
      !NO_REFRESH_PATHS.has(path) &&
      getCsrfToken()
    ) {
      const refreshed = await refreshAuthSession();
      if (refreshed) {
        return request(path, options, false);
      }
    }
    const error = await response
      .json()
      .catch(() => ({ message: "Không thể kết nối máy chủ" }));
    if (response.status === 401 && !NO_REFRESH_PATHS.has(path))
      window.dispatchEvent(new Event("session-expired"));
    const firstDetail =
      Array.isArray(error.details) && error.details[0]?.message
        ? String(error.details[0].message)
        : null;
    throw new ApiError(
      response.status,
      firstDetail && error.code === "VALIDATION_ERROR"
        ? firstDetail
        : error.message ||
            (typeof error.detail === "string" ? error.detail : null) ||
            "Yêu cầu không thành công",
      error.details,
    );
  }
  return response;
}

export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  return (await request(path, options)).json();
}

export function json(method: string, body?: unknown): RequestInit {
  return {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
  };
}

export async function download(path: string, filename: string) {
  const blob = await (await request(path)).blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const money = (value: string | number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(Number(value));

export const date = (value?: string | null) =>
  value
    ? new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Ho_Chi_Minh",
      }).format(new Date(value))
    : "—";
