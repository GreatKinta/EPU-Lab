"""NIST SP 800-63B & OWASP ASVS §2.1 password strength enforcement."""

import re

_COMMON_WEAK_PASSWORDS = frozenset(
    {
        "123456789012",
        "1234567890123",
        "012345678901",
        "000000000000",
        "111111111111",
        "password1234",
        "password12345",
        "password2025",
        "password2026",
        "qwertyuiop12",
        "qwerty123456",
        "admin1234567",
        "admin12345678",
        "administrator",
        "epulab123456",
        "epulab20252026",
        "letmein12345",
        "welcome12345",
        "iloveyou1234",
        "abc123456789",
    }
)


def _char_classes(password: str) -> int:
    classes = 0
    if re.search(r"[a-z]", password):
        classes += 1
    if re.search(r"[A-Z]", password):
        classes += 1
    if re.search(r"[0-9]", password):
        classes += 1
    if re.search(r"[^A-Za-z0-9]", password):
        classes += 1
    return classes


def validate_password_strength(
    password: str,
    *,
    email: str | None = None,
    student_code: str | None = None,
) -> str:
    """Validate password according to NIST SP 800-63B & OWASP ASVS.

    - Minimum 12 characters, maximum 128 characters.
    - Rejects common breached/sequential passwords, all-digit strings, and low-entropy repeats.
    - Rejects passwords containing the user's email local-part or student code.
    - Accepts either a 12-15 char password with >= 3 character classes
      OR a >= 16 char passphrase with >= 2 character classes.
    """
    if not isinstance(password, str) or len(password) < 12 or len(password) > 128:
        raise ValueError("Mật khẩu phải từ 12 đến 128 ký tự")

    lowered = password.strip().lower()
    if lowered in _COMMON_WEAK_PASSWORDS:
        raise ValueError("Mật khẩu quá phổ biến hoặc dễ đoán, vui lòng chọn mật khẩu mạnh hơn")

    if password.strip().isdigit():
        raise ValueError("Mật khẩu không được chỉ chứa chữ số")

    if len(set(password.lower())) < 5:
        raise ValueError("Mật khẩu chứa quá nhiều ký tự lặp lại, không đủ độ an toàn")

    if email:
        local_part = email.split("@", 1)[0].strip().lower()
        if len(local_part) >= 4 and local_part in lowered:
            raise ValueError("Mật khẩu không được chứa tên tài khoản email của bạn")

    if student_code:
        code_norm = student_code.strip().lower()
        if len(code_norm) >= 4 and code_norm in lowered:
            raise ValueError("Mật khẩu không được chứa mã sinh viên của bạn")

    classes = _char_classes(password)
    if len(password) >= 16:
        if classes < 2:
            raise ValueError(
                "Cụm mật khẩu từ 16 ký tự cần ít nhất 2 nhóm ký tự (chữ cái, chữ số hoặc ký tự đặc biệt)"
            )
    elif classes < 3:
        raise ValueError(
            "Mật khẩu 12–15 ký tự cần ít nhất 3 nhóm trong: chữ hoa, chữ thường, chữ số, ký tự đặc biệt"
        )

    return password
