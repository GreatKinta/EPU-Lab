export interface PasswordStrengthResult {
  percent: number;
  label: string;
  color: string;
  valid: boolean;
  hint: string;
}

const COMMON_WEAK = new Set([
  "123456789012",
  "1234567890123",
  "012345678901",
  "000000000000",
  "111111111111",
  "password1234",
  "password12345",
  "qwertyuiop12",
  "admin1234567",
  "epulab123456",
]);

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  if (!password) {
    return {
      percent: 0,
      label: "Chưa nhập",
      color: "#d9d9d9",
      valid: false,
      hint: "Tối thiểu 12 ký tự (kết hợp chữ hoa, chữ thường, số, ký tự đặc biệt hoặc cụm mật khẩu ≥ 16 ký tự).",
    };
  }

  let classes = 0;
  if (/[a-z]/.test(password)) classes++;
  if (/[A-Z]/.test(password)) classes++;
  if (/[0-9]/.test(password)) classes++;
  if (/[^A-Za-z0-9]/.test(password)) classes++;

  const lowered = password.trim().toLowerCase();
  const uniqueChars = new Set(password.toLowerCase()).size;
  const isDigitsOnly = /^\d+$/.test(password.trim());

  if (password.length < 12) {
    return {
      percent: Math.min(35, Math.round((password.length / 12) * 35)),
      label: "Quá ngắn",
      color: "#cf1322",
      valid: false,
      hint: `Cần thêm ít nhất ${12 - password.length} ký tự (tối thiểu 12 ký tự).`,
    };
  }

  if (COMMON_WEAK.has(lowered) || isDigitsOnly || uniqueChars < 5) {
    return {
      percent: 25,
      label: "Yếu (dễ đoán)",
      color: "#cf1322",
      valid: false,
      hint: "Không dùng toàn chữ số, ký tự lặp lại hoặc mật khẩu phổ biến.",
    };
  }

  if (password.length < 16 && classes < 3) {
    return {
      percent: 55,
      label: "Trung bình",
      color: "#d46b08",
      valid: false,
      hint: "Mật khẩu 12–15 ký tự cần ít nhất 3 nhóm (chữ hoa, thường, số, ký tự đặc biệt).",
    };
  }

  if (password.length >= 16 && classes >= 3) {
    return {
      percent: 100,
      label: "Rất mạnh",
      color: "#1b4332",
      valid: true,
      hint: "Đạt chuẩn NIST SP 800-63B & OWASP ASVS.",
    };
  }

  return {
    percent: 82,
    label: "Mạnh",
    color: "#389e0d",
    valid: true,
    hint: "Mật khẩu đạt yêu cầu bảo mật OWASP.",
  };
}
