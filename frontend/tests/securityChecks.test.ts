import { describe, it, expect, vi, afterEach } from "vitest";
import { checkHeaders, readHeaders } from "../src/features/securityChecks";

describe("Security Lab", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("does not count HSTS on HTTP or missing headers as passes", () => {
    const list = checkHeaders(new Headers(), false);
    expect(list.filter((r) => r.status === "review")).toHaveLength(5);
    expect(list.at(-1)?.status).toBe("skip");
  });
  it("checks policy values and rejects short-lived HSTS", () => {
    const result = checkHeaders(
      new Headers({
        "Content-Security-Policy":
          "default-src 'self'; script-src 'self'; object-src 'none'",
        "Strict-Transport-Security": "max-age=0",
        "X-Content-Type-Options": "nosniff",
        "Permissions-Policy": "geolocation=(),usb=(),payment=()",
        "Referrer-Policy": "same-origin",
        "X-Frame-Options": "deny",
      }),
      true,
    );
    expect(result.filter((r) => r.status === "ok")).toHaveLength(5);
    expect(result.at(-1)?.status).toBe("review");
  });
  it("recognizes HTTPS and requires the configured script policy", () => {
    const result = checkHeaders(
      new Headers({
        "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        "Content-Security-Policy":
          "default-src 'self'; script-src *; object-src 'none'",
      }),
      true,
    );
    expect(result[0].status).toBe("review");
    expect(result.at(-1)?.status).toBe("ok");
  });
  it("only requests the same-origin page without credentials", async () => {
    const request = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", request);
    await expect(readHeaders()).rejects.toThrow();
    expect(request).toHaveBeenCalledWith(
      "/security-lab",
      expect.objectContaining({
        credentials: "omit",
        redirect: "error",
        method: "HEAD",
        mode: "same-origin",
      }),
    );
  });
});
