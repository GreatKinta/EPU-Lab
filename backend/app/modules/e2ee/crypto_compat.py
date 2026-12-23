"""Offline Python counterpart to frontend Web Crypto API (EPU-E2EE-v1).

Used ONLY by the development scale seeder (seed_scale.py) and automated tests
(test_e2ee_privacy.py) to prove byte-level interoperability with browser Web Crypto API.
The live FastAPI router NEVER imports this module (Zero-Knowledge server invariant).
"""

import base64
import hashlib
import json
import os
from dataclasses import dataclass

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.modules.e2ee.schemas import compute_jwk_fingerprint

VAULT_AAD = b"epulab-e2ee-vault-v1"
DEFAULT_KDF_ITERATIONS = 310_000


def _b64url_32(value: int) -> str:
    return base64.urlsafe_b64encode(value.to_bytes(32, "big")).rstrip(b"=").decode("ascii")


def _from_b64url_32(text: str) -> int:
    padded = text + "=" * ((4 - len(text) % 4) % 4)
    return int.from_bytes(base64.urlsafe_b64decode(padded.encode("ascii")), "big")


@dataclass
class IdentityBundle:
    private_key: ec.EllipticCurvePrivateKey
    public_key_jwk: dict[str, str]
    key_fingerprint: str
    encrypted_private_key: str
    kdf_salt: str
    kdf_iv: str
    kdf_iterations: int

    def as_upload_payload(self) -> dict:
        return {
            "algorithm": "ECDH-P256-AES256GCM",
            "public_key_jwk": self.public_key_jwk,
            "encrypted_private_key": self.encrypted_private_key,
            "kdf_salt": self.kdf_salt,
            "kdf_iv": self.kdf_iv,
            "kdf_iterations": self.kdf_iterations,
        }


def generate_identity_bundle(
    passphrase: str, iterations: int = DEFAULT_KDF_ITERATIONS
) -> IdentityBundle:
    private_key = ec.generate_private_key(ec.SECP256R1())
    pub_nums = private_key.public_key().public_numbers()
    public_jwk = {
        "crv": "P-256",
        "kty": "EC",
        "x": _b64url_32(pub_nums.x),
        "y": _b64url_32(pub_nums.y),
    }
    fingerprint = compute_jwk_fingerprint(public_jwk)

    pkcs8_der = private_key.private_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    salt = os.urandom(16)
    iv = os.urandom(12)
    kek = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, iterations, dklen=32)
    encrypted_pk = AESGCM(kek).encrypt(iv, pkcs8_der, VAULT_AAD)

    return IdentityBundle(
        private_key=private_key,
        public_key_jwk=public_jwk,
        key_fingerprint=fingerprint,
        encrypted_private_key=base64.b64encode(encrypted_pk).decode("ascii"),
        kdf_salt=base64.b64encode(salt).decode("ascii"),
        kdf_iv=base64.b64encode(iv).decode("ascii"),
        kdf_iterations=iterations,
    )


def unlock_private_key_vault(
    encrypted_private_key: str,
    kdf_salt: str,
    kdf_iv: str,
    kdf_iterations: int,
    passphrase: str,
) -> ec.EllipticCurvePrivateKey:
    salt = base64.b64decode(kdf_salt)
    iv = base64.b64decode(kdf_iv)
    cipher = base64.b64decode(encrypted_private_key)
    kek = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, kdf_iterations, dklen=32)
    pkcs8_der = AESGCM(kek).decrypt(iv, cipher, VAULT_AAD)
    key = serialization.load_der_private_key(pkcs8_der, password=None)
    assert isinstance(key, ec.EllipticCurvePrivateKey)
    return key


def public_key_from_jwk(jwk: dict[str, str]) -> ec.EllipticCurvePublicKey:
    nums = ec.EllipticCurvePublicNumbers(
        _from_b64url_32(jwk["x"]),
        _from_b64url_32(jwk["y"]),
        ec.SECP256R1(),
    )
    return nums.public_key()


def derive_conversation_key(
    my_private_key: ec.EllipticCurvePrivateKey,
    peer_public_jwk: dict[str, str],
    conversation_id: str,
    user_id_a: str,
    user_id_b: str,
) -> bytes:
    peer_pub = public_key_from_jwk(peer_public_jwk)
    shared_secret = my_private_key.exchange(ec.ECDH(), peer_pub)
    low, high = sorted([user_id_a, user_id_b])
    return HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=conversation_id.encode(),
        info=f"epulab-e2ee-v1:{low}:{high}".encode(),
    ).derive(shared_secret)


def encrypt_message_and_media(
    *,
    conversation_key: bytes,
    conversation_id: str,
    sender_id: str,
    recipient_id: str,
    text: str,
    media_bytes: bytes | None = None,
    file_name: str | None = None,
    mime_type: str | None = None,
) -> dict:
    msg_aad = f"epulab-e2ee-msg-v1|{conversation_id}|{sender_id}|{recipient_id}".encode()
    dek = os.urandom(32)
    wrap_iv = os.urandom(12)
    msg_iv = os.urandom(12)

    wrapped_dek = AESGCM(conversation_key).encrypt(wrap_iv, dek, msg_aad)
    dek_gcm = AESGCM(dek)

    encrypted_media: bytes | None = None
    attachment: dict | None = None
    if media_bytes is not None:
        media_iv = os.urandom(12)
        media_aad = (
            f"epulab-e2ee-media-v1|{conversation_id}|{sender_id}|{recipient_id}".encode()
        )
        encrypted_media = dek_gcm.encrypt(media_iv, media_bytes, media_aad)
        attachment = {
            "file_name": file_name or "attachment.bin",
            "mime_type": mime_type or "application/octet-stream",
            "size": len(media_bytes),
            "media_iv": base64.b64encode(media_iv).decode("ascii"),
            "media_sha256": hashlib.sha256(encrypted_media).hexdigest(),
        }

    envelope: dict = {"v": 1, "text": text}
    if attachment is not None:
        envelope["attachment"] = attachment

    ciphertext = dek_gcm.encrypt(
        msg_iv,
        json.dumps(envelope, ensure_ascii=False).encode("utf-8"),
        msg_aad,
    )
    return {
        "ciphertext_b64": base64.b64encode(ciphertext).decode("ascii"),
        "msg_iv": base64.b64encode(msg_iv).decode("ascii"),
        "wrapped_key_b64": base64.b64encode(wrapped_dek).decode("ascii"),
        "wrap_iv": base64.b64encode(wrap_iv).decode("ascii"),
        "encrypted_media": encrypted_media,
    }


def decrypt_message_and_media(
    *,
    conversation_key: bytes,
    conversation_id: str,
    sender_id: str,
    recipient_id: str,
    ciphertext_b64: str,
    msg_iv: str,
    wrapped_key_b64: str,
    wrap_iv: str,
    encrypted_media: bytes | None = None,
) -> tuple[dict, bytes | None]:
    msg_aad = f"epulab-e2ee-msg-v1|{conversation_id}|{sender_id}|{recipient_id}".encode()
    dek = AESGCM(conversation_key).decrypt(
        base64.b64decode(wrap_iv),
        base64.b64decode(wrapped_key_b64),
        msg_aad,
    )
    dek_gcm = AESGCM(dek)
    plain_json = dek_gcm.decrypt(
        base64.b64decode(msg_iv),
        base64.b64decode(ciphertext_b64),
        msg_aad,
    )
    payload = json.loads(plain_json.decode("utf-8"))

    plain_media: bytes | None = None
    if encrypted_media is not None and payload.get("attachment"):
        att = payload["attachment"]
        if hashlib.sha256(encrypted_media).hexdigest() != att["media_sha256"]:
            raise ValueError("Ciphertext media SHA-256 mismatch")
        media_aad = (
            f"epulab-e2ee-media-v1|{conversation_id}|{sender_id}|{recipient_id}".encode()
        )
        plain_media = dek_gcm.decrypt(
            base64.b64decode(att["media_iv"]),
            encrypted_media,
            media_aad,
        )
    return payload, plain_media
