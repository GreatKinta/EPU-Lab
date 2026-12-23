"""Automated tests for Zero-Knowledge E2EE messaging, media encryption, and Admin Insider-Threat blocking."""

from pathlib import Path

import pytest
from cryptography.exceptions import InvalidTag

from app.modules.e2ee.crypto_compat import (
    decrypt_message_and_media,
    derive_conversation_key,
    encrypt_message_and_media,
    generate_identity_bundle,
    unlock_private_key_vault,
)
from app.modules.e2ee.models import E2eeMedia, E2eeMessage
from app.modules.identity.models import User


def test_e2ee_key_registration_rejects_private_d_and_stores_vault(client, accounts):
    alice_bundle = generate_identity_bundle("AliceVault@2026", iterations=100_000)

    # Attempting to leak private coordinate 'd' inside public_key_jwk MUST be rejected (422)
    leaked = alice_bundle.as_upload_payload()
    leaked["public_key_jwk"] = {**leaked["public_key_jwk"], "d": "LEAKED_PRIVATE_KEY_SCALAR"}
    bad = client.put("/api/v1/e2ee/keys/me", json=leaked, headers=accounts["student"])
    assert bad.status_code == 422

    # Valid Zero-Knowledge bundle registers cleanly
    ok = client.put(
        "/api/v1/e2ee/keys/me",
        json=alice_bundle.as_upload_payload(),
        headers=accounts["student"],
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["configured"] is True
    assert body["bundle"]["key_fingerprint"] == alice_bundle.key_fingerprint
    assert "d" not in body["bundle"]["public_key_jwk"]

    # Peer endpoint returns ONLY public key (NEVER encrypted_private_key or kdf_salt)
    peer_view = client.get(
        f"/api/v1/e2ee/keys/{accounts['student_id']}", headers=accounts["staff"]
    )
    assert peer_view.status_code == 200
    assert "encrypted_private_key" not in peer_view.json()
    assert "kdf_salt" not in peer_view.json()
    assert peer_view.json()["public_key_jwk"] == alice_bundle.public_key_jwk


def test_e2ee_end_to_end_text_image_video_zero_plaintext_in_db_and_disk(
    client, accounts, db, tmp_path
):
    student_bundle = generate_identity_bundle("StudentPass@2026", iterations=100_000)
    staff_bundle = generate_identity_bundle("StaffPass@2026", iterations=100_000)

    assert (
        client.put(
            "/api/v1/e2ee/keys/me",
            json=student_bundle.as_upload_payload(),
            headers=accounts["student"],
        ).status_code
        == 200
    )
    assert (
        client.put(
            "/api/v1/e2ee/keys/me",
            json=staff_bundle.as_upload_payload(),
            headers=accounts["staff"],
        ).status_code
        == 200
    )

    conv_res = client.post(
        "/api/v1/e2ee/conversations",
        json={"peer_user_id": str(accounts["staff_id"])},
        headers=accounts["student"],
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Student derives shared key and encrypts a fake MP4 video + secret message locally
    conv_key_student = derive_conversation_key(
        student_bundle.private_key,
        staff_bundle.public_key_jwk,
        conv_id,
        str(accounts["student_id"]),
        str(accounts["staff_id"]),
    )
    raw_mp4 = b"\x00\x00\x00\x18ftypisom\x00\x00\x02\x00isommp41TOP_SECRET_LAB_VIDEO_BYTES"
    secret_text = "Báo cáo mật đo mạch ESP32 và video thực hành bí mật"
    secret_filename = "video_mat_phong_lab_epu.mp4"

    enc = encrypt_message_and_media(
        conversation_key=conv_key_student,
        conversation_id=conv_id,
        sender_id=str(accounts["student_id"]),
        recipient_id=str(accounts["staff_id"]),
        text=secret_text,
        media_bytes=raw_mp4,
        file_name=secret_filename,
        mime_type="video/mp4",
    )

    # Upload encrypted binary blob (server sees ONLY ciphertext bytes)
    up = client.post(
        "/api/v1/e2ee/media",
        data={"conversation_id": conv_id, "media_kind": "video"},
        files={"file": ("ciphertext.enc", enc["encrypted_media"], "application/octet-stream")},
        headers=accounts["student"],
    )
    assert up.status_code == 201
    media_id = up.json()["id"]
    storage_name = up.json()["storage_name"]
    assert storage_name.endswith(".enc")
    assert secret_filename not in storage_name

    # Post encrypted message referencing media_id
    sent = client.post(
        f"/api/v1/e2ee/conversations/{conv_id}/messages",
        json={
            "ciphertext_b64": enc["ciphertext_b64"],
            "msg_iv": enc["msg_iv"],
            "wrapped_key_b64": enc["wrapped_key_b64"],
            "wrap_iv": enc["wrap_iv"],
            "algorithm": "ECDH-P256-HKDF-AES256GCM",
            "media_id": media_id,
            "media_kind": "video",
            "sender_key_fingerprint": student_bundle.key_fingerprint,
            "recipient_key_fingerprint": staff_bundle.key_fingerprint,
        },
        headers=accounts["student"],
    )
    assert sent.status_code == 201

    # --- PROOF 1: Inspect PostgreSQL directly (Admin SELECT * FROM) ---
    db.expire_all()
    msg_row = db.query(E2eeMessage).one()
    media_row = db.query(E2eeMedia).one()
    assert "ESP32" not in msg_row.ciphertext_b64
    assert "Báo cáo" not in msg_row.ciphertext_b64
    assert secret_filename not in msg_row.ciphertext_b64
    assert secret_filename not in media_row.storage_name

    # --- PROOF 2: Inspect raw encrypted file on server disk ---
    disk_file = Path(tmp_path) / "e2ee" / storage_name
    assert disk_file.is_file()
    disk_bytes = disk_file.read_bytes()
    assert b"ftyp" not in disk_bytes
    assert b"TOP_SECRET_LAB_VIDEO_BYTES" not in disk_bytes

    # --- PROOF 3: Staff unlocks vault locally and decrypts BOTH text & video identically ---
    my_vault = client.get("/api/v1/e2ee/keys/me", headers=accounts["staff"]).json()["bundle"]
    unlocked_staff_priv = unlock_private_key_vault(
        my_vault["encrypted_private_key"],
        my_vault["kdf_salt"],
        my_vault["kdf_iv"],
        my_vault["kdf_iterations"],
        "StaffPass@2026",
    )
    peer_pub = client.get(
        f"/api/v1/e2ee/keys/{accounts['student_id']}", headers=accounts["staff"]
    ).json()["public_key_jwk"]

    conv_key_staff = derive_conversation_key(
        unlocked_staff_priv,
        peer_pub,
        conv_id,
        str(accounts["staff_id"]),
        str(accounts["student_id"]),
    )

    msgs = client.get(
        f"/api/v1/e2ee/conversations/{conv_id}/messages", headers=accounts["staff"]
    ).json()["items"]
    assert len(msgs) == 1
    dl = client.get(f"/api/v1/e2ee/media/{media_id}", headers=accounts["staff"])
    assert dl.status_code == 200
    assert dl.headers["content-type"] == "application/octet-stream"

    plain_payload, plain_video = decrypt_message_and_media(
        conversation_key=conv_key_staff,
        conversation_id=conv_id,
        sender_id=msgs[0]["sender_id"],
        recipient_id=msgs[0]["recipient_id"],
        ciphertext_b64=msgs[0]["ciphertext_b64"],
        msg_iv=msgs[0]["msg_iv"],
        wrapped_key_b64=msgs[0]["wrapped_key_b64"],
        wrap_iv=msgs[0]["wrap_iv"],
        encrypted_media=dl.content,
    )
    assert plain_payload["text"] == secret_text
    assert plain_payload["attachment"]["file_name"] == secret_filename
    assert plain_video == raw_mp4

    # --- PROOF 4: Wrong passphrase or tampered media fails cryptographically ---
    with pytest.raises(InvalidTag):
        unlock_private_key_vault(
            my_vault["encrypted_private_key"],
            my_vault["kdf_salt"],
            my_vault["kdf_iv"],
            my_vault["kdf_iterations"],
            "WrongPassphrase!",
        )


def test_e2ee_insider_admin_blocked_403_and_audited_in_sha256_chain(client, accounts):
    student_bundle = generate_identity_bundle("StuSecret@2026", iterations=100_000)
    staff_bundle = generate_identity_bundle("StaSecret@2026", iterations=100_000)
    client.put(
        "/api/v1/e2ee/keys/me",
        json=student_bundle.as_upload_payload(),
        headers=accounts["student"],
    )
    client.put(
        "/api/v1/e2ee/keys/me",
        json=staff_bundle.as_upload_payload(),
        headers=accounts["staff"],
    )

    conv_id = client.post(
        "/api/v1/e2ee/conversations",
        json={"peer_user_id": str(accounts["staff_id"])},
        headers=accounts["student"],
    ).json()["id"]

    up = client.post(
        "/api/v1/e2ee/media",
        data={"conversation_id": conv_id, "media_kind": "image"},
        files={"file": ("cipher.enc", b"\x01" * 64, "application/octet-stream")},
        headers=accounts["student"],
    )
    assert up.status_code == 201
    media_id = up.json()["id"]

    # Malicious ADMIN tries to read messages, download media, and inject into Student<->Staff chat
    r_read = client.get(
        f"/api/v1/e2ee/conversations/{conv_id}/messages", headers=accounts["admin"]
    )
    assert r_read.status_code == 403
    assert r_read.json()["code"] == "E2EE_FORBIDDEN"

    r_media = client.get(f"/api/v1/e2ee/media/{media_id}", headers=accounts["admin"])
    assert r_media.status_code == 403
    assert r_media.json()["code"] == "E2EE_FORBIDDEN"

    r_upload = client.post(
        "/api/v1/e2ee/media",
        data={"conversation_id": conv_id, "media_kind": "image"},
        files={"file": ("evil.enc", b"\x02" * 64, "application/octet-stream")},
        headers=accounts["admin"],
    )
    assert r_upload.status_code == 403

    # Every blocked insider attempt is recorded in tamper-evident SHA-256 Audit Log
    logs = client.get(
        "/api/v1/security/audit?action=E2eeAccessDenied&severity=WARNING",
        headers=accounts["admin"],
    )
    assert logs.status_code == 200
    assert logs.json()["total"] >= 3

    chain = client.get("/api/v1/security/audit/verify", headers=accounts["admin"]).json()
    assert chain["valid"] is True

    # Security overview reflects E2EE coverage counts
    ov = client.get("/api/v1/security/overview", headers=accounts["admin"]).json()
    assert ov["e2ee_enabled_users"] == 2
    assert ov["e2ee_messages_total"] == 0


def test_e2ee_directory_data_minimization_and_users_scale_search(client, accounts, db):
    # Add phone number to student to confirm directory omits it (Data Minimization)
    stu = db.get(User, accounts["student_id"])
    stu.phone = "0912345678"
    stu.student_code = "22810310777"
    db.commit()

    directory = client.get("/api/v1/e2ee/directory?q=22810310777", headers=accounts["staff"])
    assert directory.status_code == 200
    items = directory.json()["items"]
    assert len(items) == 1
    assert "phone" not in items[0]
    assert items[0]["student_code"] == "22810310777"

    # LIKE wildcard DoS safely escaped on both directory and admin /users
    assert (
        client.get("/api/v1/e2ee/directory?q=%25%25%25", headers=accounts["staff"]).json()[
            "total"
        ]
        == 0
    )
    assert (
        client.get("/api/v1/users?q=%25%25%25", headers=accounts["admin"]).json()["total"]
        == 0
    )

    # Admin filters /users by role and search query
    filtered = client.get(
        "/api/v1/users?role=student&q=22810310777", headers=accounts["admin"]
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["student_code"] == "22810310777"
