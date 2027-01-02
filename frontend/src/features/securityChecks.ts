export type HeaderCheck = {
  name: string;
  value: string;
  expected: string;
  status: "ok" | "review" | "skip";
};

// Only the application's own HTML response is measured. Never send cookies to a caller-supplied target.
export function checkHeaders(headers: Headers, https: boolean): HeaderCheck[] {
  const results: HeaderCheck[] = [];
  function check(
    name: string,
    expected: string,
    matches: (value: string) => boolean,
    skip = false,
  ) {
    const value = headers.get(name)?.trim() || "";
    results.push({
      name,
      value,
      expected,
      status: skip
        ? "skip"
        : value && matches(value.toLowerCase())
          ? "ok"
          : "review",
    });
  }
  check(
    "Content-Security-Policy",
    "Giới hạn nguồn mặc định và script trong cùng nguồn, chặn đối tượng nhúng.",
    (v) => {
      const parts = v.split(";").map((s) => s.trim().replace(/\s+/g, " "));
      return [
        "default-src 'self'",
        "script-src 'self'",
        "object-src 'none'",
      ].every(
        (rule) =>
          parts.find((p) => p.split(" ")[0] === rule.split(" ")[0]) === rule,
      );
    },
  );
  check(
    "X-Content-Type-Options",
    "Yêu cầu trình duyệt tôn trọng kiểu nội dung đã khai báo.",
    (v) => v === "nosniff",
  );
  check(
    "X-Frame-Options",
    "Chỉ cho phép trang cùng nguồn nhúng hoặc chặn toàn bộ.",
    (v) => ["sameorigin", "deny"].includes(v),
  );
  check(
    "Referrer-Policy",
    "Giới hạn thông tin địa chỉ trang gửi sang nguồn khác.",
    (v) =>
      [
        "strict-origin-when-cross-origin",
        "strict-origin",
        "no-referrer",
        "same-origin",
      ].includes(v),
  );
  check(
    "Permissions-Policy",
    "Tắt định vị, USB và thanh toán trên trang này.",
    (v) =>
      ["geolocation=()", "usb=()", "payment=()"].every((rule) =>
        v.replace(/\s/g, "").split(",").includes(rule),
      ),
  );
  check(
    "Strict-Transport-Security",
    https
      ? "Yêu cầu HTTPS với thời hạn tối thiểu một năm."
      : "Cần kiểm tra lại trên HTTPS. Trình duyệt bỏ qua HSTS trên HTTP.",
    (v) => {
      const matches = v
        .split(";")
        .map((s) => s.trim())
        .filter((s) => s.startsWith("max-age="));
      return (
        matches.length === 1 &&
        /^max-age=\d+$/.test(matches[0]) &&
        Number(matches[0].slice(8)) >= 31536000
      );
    },
    !https,
  );
  return results;
}

export async function readHeaders(signal?: AbortSignal) {
  const response = await fetch("/security-lab", {
    method: "HEAD",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    credentials: "omit",
    signal,
  });
  if (
    !response.ok ||
    !response.headers.get("content-type")?.includes("text/html")
  )
    throw new Error("Không đọc được phản hồi HTML");
  return checkHeaders(response.headers, location.protocol === "https:");
}

export const risks = [
  [
    "A01",
    "Kiểm soát truy cập",
    "Kiểm tra chủ sở hữu mạch và hạn chia sẻ mỗi khi mở bản sao.",
    "Thử thu hồi quyền rồi mở lại trang cũ. API trả 403.",
  ],
  [
    "A02",
    "Bảo vệ dữ liệu",
    "Băm mật khẩu bằng Argon2id. Hỗ trợ mã hóa đầu cuối cho tin nhắn.",
    "Kiểm thử quyền riêng tư của tin nhắn. Kiểm tra thêm TLS khi triển khai.",
  ],
  [
    "A03",
    "Chèn lệnh",
    "Truy vấn nghiệp vụ dùng tham số của SQLAlchemy.",
    "Đối chiếu cách lọc nhật ký. Cần rà soát riêng từng nơi nhận dữ liệu.",
  ],
  [
    "A04",
    "Thiết kế thiếu an toàn",
    "Tách quyền sao chép dự án khỏi quyền điều khiển mô phỏng.",
    "Thử hai tài khoản độc lập. Chỉ chủ phiên được gửi lệnh.",
  ],
  [
    "A05",
    "Cấu hình bảo mật",
    "Express đặt chính sách trình duyệt trên phản hồi HTML.",
    "Kiểm tra các HTTP header tại trang này, kiểm tra HSTS trên HTTPS.",
  ],
  [
    "A06",
    "Thư viện lỗi thời",
    "Dự án cố định phiên bản trong các tệp khóa phụ thuộc.",
    "Cần đối chiếu kết quả quét thư viện riêng trước khi phát hành.",
  ],
  [
    "A07",
    "Xác thực và phiên",
    "Hỗ trợ TOTP, xoay vòng refresh token và thu hồi từng phiên.",
    "Thu hồi thiết bị thứ hai. Yêu cầu xác thực lại nhận 401.",
  ],
  [
    "A08",
    "Toàn vẹn dữ liệu",
    "Liên kết bản ghi nhật ký bằng SHA-256 và kiểm tra thứ tự.",
    "Xem số bản ghi ngoài chuỗi. Chưa xác minh chuỗi cung ứng phần mềm.",
  ],
  [
    "A09",
    "Ghi log và giám sát",
    "Ghi sự kiện từ chối, tiếp nhận và hoàn tất xử lý.",
    "Xem lịch sử xử lý cảnh báo trong An ninh & Nhật ký.",
  ],
  [
    "A10",
    "Yêu cầu phía máy chủ (SSRF)",
    "Trình kiểm tra header chỉ đọc đường dẫn cố định cùng nguồn từ trình duyệt.",
    "Cần đánh giá riêng các kết nối đi từ máy chủ, kể cả dịch vụ AI.",
  ],
];
