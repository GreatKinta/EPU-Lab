export type Traffic = {
  enabled: boolean;
  auth: number;
  api: number;
  windowMs: number;
  startedAt: number;
  minutes: [number, number, number][];
};
export function readTraffic(raw: string | null): Traffic | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw);
    const valid = (v: unknown) =>
      typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
    if (
      typeof t?.enabled !== "boolean" ||
      ![t.auth, t.api, t.startedAt, t.windowMs].every(valid) ||
      !Array.isArray(t.minutes) ||
      t.minutes.length !== 12
    )
      return null;
    if (
      !t.minutes.every(
        (b: unknown) =>
          Array.isArray(b) && b.length === 3 && b.every(valid) && b[1] >= b[2],
      )
    )
      return null;
    return t;
  } catch {
    return null;
  }
}
export const roles = ["Sinh viên", "Giảng viên", "Cán bộ", "Quản trị"];
export const rules = [
  ["Nộp bài của lớp đã tham gia", 0],
  ["Chấm bài trong lớp mình phụ trách", 1],
  ["Trả lời phiếu với tư cách hỗ trợ", 2, 3],
  ["Xem nhật ký an ninh và cấp vai trò", 3],
  ["Điều khiển phiên mô phỏng của mình", 0, 1, 2, 3],
] as const;
export function canDo(index: number, role: number) {
  const [, ...allowed] = rules[index];
  return allowed.some((id) => id === role);
}
export const scenarios = [
  "SQL Injection",
  "XSS",
  "CSRF",
  "Giới hạn tần suất",
  "Khóa tài khoản",
  "Phân quyền",
  "Bảo mật phiên",
  "Giám sát",
];
export function csrfDecision(matched: boolean, allowedOrigin: boolean) {
  return !matched
    ? "403 · Thiếu hoặc sai mã CSRF"
    : !allowedOrigin
      ? "403 · Nguồn không được phép"
      : "Qua bước kiểm tra CSRF";
}
export function totals(t: Traffic) {
  return t.minutes.reduce(
    (a, [, n, r]) => ({ requests: a.requests + n, limited: a.limited + r }),
    { requests: 0, limited: 0 },
  );
}
export function sampleQuota(n: number) {
  const limit = 5;
  return { allowed: Math.min(n, limit), limited: Math.max(0, n - limit) };
}
