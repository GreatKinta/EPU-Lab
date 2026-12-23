import hashlib
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile

from app.core.config import get_settings
from app.core.errors import AppError

_E2EE_SUBDIR = "e2ee"


def _e2ee_dir() -> Path:
    directory = get_settings().upload_dir / _E2EE_SUBDIR
    directory.mkdir(parents=True, exist_ok=True)
    return directory


async def read_encrypted_upload(file: UploadFile) -> bytes:
    limit = get_settings().max_e2ee_media_bytes
    content = await file.read(limit + 1)
    if len(content) > limit:
        max_mb = max(1, limit // (1024 * 1024))
        raise AppError(413, "FILE_TOO_LARGE", f"Tệp mã hóa vượt quá giới hạn {max_mb} MB")
    # AES-256-GCM ciphertext must contain at least 16-byte authentication tag + 1 byte data
    if len(content) < 17:
        raise AppError(422, "INVALID_CIPHERTEXT", "Tệp bản mã không hợp lệ hoặc quá ngắn")
    return content


def save_encrypted_blob(content: bytes) -> tuple[str, str]:
    """Persist opaque AES-256-GCM ciphertext bytes without storing any original filename."""
    directory = _e2ee_dir()
    storage_name = f"{uuid4().hex}.enc"
    digest = hashlib.sha256(content).hexdigest()
    (directory / storage_name).write_bytes(content)
    return storage_name, digest


def encrypted_blob_path(storage_name: str | None) -> Path:
    if not storage_name or Path(storage_name).name != storage_name or not storage_name.endswith(".enc"):
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tệp mã hóa")
    path = get_settings().upload_dir / _E2EE_SUBDIR / storage_name
    if not path.is_file():
        raise AppError(404, "NOT_FOUND", "Không tìm thấy tệp mã hóa")
    return path


def delete_encrypted_blob(storage_name: str | None) -> None:
    if not storage_name or Path(storage_name).name != storage_name or not storage_name.endswith(".enc"):
        return
    path = get_settings().upload_dir / _E2EE_SUBDIR / storage_name
    try:
        if path.is_file():
            path.unlink()
    except OSError:
        pass
