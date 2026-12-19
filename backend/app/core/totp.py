"""Pure-stdlib RFC 6238 TOTP (2FA), Encrypt-then-MAC secret storage, and backup codes."""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote

TOTP_PERIOD_SECONDS = 30
TOTP_DIGITS = 6
_ENC_PREFIX = "v1"


def _derive_subkeys(master_secret: str) -> tuple[bytes, bytes]:
    raw = master_secret.encode("utf-8")
    enc_key = hashlib.sha256(b"epulab:totp:enc:v1:" + raw).digest()
    mac_key = hashlib.sha256(b"epulab:totp:mac:v1:" + raw).digest()
    return enc_key, mac_key


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hashlib.sha256(enc_key + nonce + struct.pack(">I", counter)).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secret(plaintext: str, master_secret: str) -> str:
    """Encrypt a TOTP secret for database storage using Encrypt-then-MAC."""
    enc_key, mac_key = _derive_subkeys(master_secret)
    nonce = secrets.token_bytes(16)
    pt_bytes = plaintext.encode("utf-8")
    stream = _keystream(enc_key, nonce, len(pt_bytes))
    ct_bytes = bytes(a ^ b for a, b in zip(pt_bytes, stream, strict=True))
    mac = hmac.new(mac_key, _ENC_PREFIX.encode("ascii") + nonce + ct_bytes, hashlib.sha256).digest()
    return ":".join(
        [
            _ENC_PREFIX,
            base64.urlsafe_b64encode(nonce).decode("ascii"),
            base64.urlsafe_b64encode(ct_bytes).decode("ascii"),
            base64.urlsafe_b64encode(mac).decode("ascii"),
        ]
    )


def decrypt_secret(token: str, master_secret: str) -> str:
    """Verify MAC in constant time and decrypt a stored TOTP secret."""
    parts = (token or "").split(":")
    if len(parts) != 4 or parts[0] != _ENC_PREFIX:
        raise ValueError("Invalid encrypted TOTP secret format")
    enc_key, mac_key = _derive_subkeys(master_secret)
    nonce = base64.urlsafe_b64decode(parts[1].encode("ascii"))
    ct_bytes = base64.urlsafe_b64decode(parts[2].encode("ascii"))
    received_mac = base64.urlsafe_b64decode(parts[3].encode("ascii"))
    expected_mac = hmac.new(
        mac_key, _ENC_PREFIX.encode("ascii") + nonce + ct_bytes, hashlib.sha256
    ).digest()
    if not hmac.compare_digest(received_mac, expected_mac):
        raise ValueError("Encrypted TOTP secret failed integrity check")
    stream = _keystream(enc_key, nonce, len(ct_bytes))
    pt_bytes = bytes(a ^ b for a, b in zip(ct_bytes, stream, strict=True))
    return pt_bytes.decode("utf-8")


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32 secret (RFC 6238 / Google Authenticator compatible)."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def _normalize_b32(secret: str) -> bytes:
    cleaned = secret.strip().replace(" ", "").upper()
    pad = (-len(cleaned)) % 8
    return base64.b32decode(cleaned + ("=" * pad), casefold=True)


def generate_totp_code(secret: str, for_time: int | None = None) -> str:
    """Compute a 6-digit RFC 6238 TOTP code for the given Unix timestamp."""
    ts = int(time.time() if for_time is None else for_time)
    counter = ts // TOTP_PERIOD_SECONDS
    key = _normalize_b32(secret)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF) % (
        10**TOTP_DIGITS
    )
    return f"{code_int:0{TOTP_DIGITS}d}"


def verify_totp_step(
    secret: str, code: str, *, window: int = 1, for_time: int | None = None
) -> int | None:
    """Verify a 6-digit TOTP code and return the matched 30s time step (or None)."""
    cleaned = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(cleaned) != TOTP_DIGITS:
        return None
    ts = int(time.time() if for_time is None else for_time)
    base_step = ts // TOTP_PERIOD_SECONDS
    matched_step: int | None = None
    for offset in range(-window, window + 1):
        step = base_step + offset
        expected = generate_totp_code(secret, for_time=step * TOTP_PERIOD_SECONDS)
        if hmac.compare_digest(cleaned, expected) and matched_step is None:
            matched_step = step
    return matched_step


def verify_totp(secret: str, code: str, *, window: int = 1, for_time: int | None = None) -> bool:
    """Verify a 6-digit TOTP code across [-window, +window] 30s steps in constant time."""
    return verify_totp_step(secret, code, window=window, for_time=for_time) is not None


def build_otpauth_uri(secret: str, email: str, issuer: str = "EPU Lab") -> str:
    label = f"{quote(issuer)}:{quote(email)}"
    return (
        f"otpauth://totp/{label}"
        f"?secret={quote(secret)}&issuer={quote(issuer)}"
        f"&algorithm=SHA1&digits={TOTP_DIGITS}&period={TOTP_PERIOD_SECONDS}"
    )


def generate_backup_codes(count: int = 8) -> list[str]:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    codes: list[str] = []
    for _ in range(count):
        part1 = "".join(secrets.choice(alphabet) for _ in range(4))
        part2 = "".join(secrets.choice(alphabet) for _ in range(4))
        codes.append(f"{part1}-{part2}")
    return codes


def hash_backup_code(code: str) -> str:
    normalized = code.strip().replace("-", "").replace(" ", "").upper()
    salt = secrets.token_hex(8)
    digest = hashlib.sha256(f"{salt}:{normalized}".encode()).hexdigest()
    return f"{salt}${digest}"


def consume_backup_code(code: str, stored_hashes: list[str] | None) -> tuple[bool, list[str]]:
    """Match a one-time backup code in constant time and remove it on success."""
    if not stored_hashes:
        return False, []
    normalized = (code or "").strip().replace("-", "").replace(" ", "").upper()
    if len(normalized) < 6:
        return False, list(stored_hashes)
    matched_idx: int | None = None
    for idx, entry in enumerate(stored_hashes):
        if "$" not in entry:
            continue
        salt, expected_hex = entry.split("$", 1)
        candidate_hex = hashlib.sha256(f"{salt}:{normalized}".encode()).hexdigest()
        if hmac.compare_digest(candidate_hex, expected_hex) and matched_idx is None:
            matched_idx = idx
    if matched_idx is None:
        return False, list(stored_hashes)
    remaining = [h for idx, h in enumerate(stored_hashes) if idx != matched_idx]
    return True, remaining
