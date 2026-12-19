"""Comprehensive edge-case and adversarial tests across all LabChain features."""

import json
from datetime import UTC, datetime, timedelta
from io import BytesIO

from openpyxl import Workbook, load_workbook
from PIL import Image
from test_borrowing import command, loan
from test_inventory import create, payload

from app.core.db import utcnow
from app.infrastructure.files.storage import validate_image
from app.modules.ai.service import parse
from app.modules.borrowing.models import Loan
from app.modules.identity.models import User


def _make_xlsx(headers: list[str], rows: list[list[object]]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(headers)
    for r in rows:
        ws.append(r)
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_xlsx_import_trailing_empty_optional_description(client, accounts):
    """Real Excel files omit trailing None cells on rows where optional description is empty."""
    headers = ["code", "name", "product_type", "quantity_total", "unit", "price", "description"]
    # Row with trailing empty description (only 6 populated cells)
    content = _make_xlsx(headers, [["EQ-BLANK-DESC", "Cảm biến nhiệt", "Cảm biến", 5, "cái", "50000.00"]])
    resp = client.post(
        "/api/v1/equipment/import?format=xlsx&dry_run=false",
        files={"file": ("blank_desc.xlsx", content)},
        headers=accounts["staff"],
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["imported"] == 1


def test_xlsx_import_excel_float_price_and_numeric_code(client, accounts):
    """Excel commonly stores decimal prices as IEEE-754 floats (e.g. 150000.55) and numeric codes as ints."""
    headers = ["code", "name", "product_type", "quantity_total", "unit", "price", "description"]
    content = _make_xlsx(
        headers,
        [
            ["EQ-FLOAT-1", "Nguồn DC", "Nguồn", 3, "bộ", 150000.55, "Giá kiểu float Excel"],
            [100200, "Mỏ hàn", "Dụng cụ", 2, "cái", 99.9, "Mã dạng số trong Excel"],
        ],
    )
    resp = client.post(
        "/api/v1/equipment/import?format=xlsx&dry_run=false",
        files={"file": ("excel_types.xlsx", content)},
        headers=accounts["staff"],
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()
    assert data["valid"] and data["imported"] == 2


def test_xlsx_import_with_header_having_no_description_column(client, accounts):
    """XLSX omitting optional description column altogether should still import."""
    headers = ["code", "name", "product_type", "quantity_total", "unit", "price"]
    content = _make_xlsx(headers, [["EQ-NO-DESC", "Dây nối", "Phụ kiện", 20, "sợi", "5000.00"]])
    resp = client.post(
        "/api/v1/equipment/import?format=xlsx&dry_run=false",
        files={"file": ("no_desc.xlsx", content)},
        headers=accounts["staff"],
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["imported"] == 1


def test_import_malformed_json_xml_and_duplicate_archived_code(client, accounts):
    # Non-dict entries in JSON array
    bad_json = json.dumps([123, None, "hello"]).encode()
    r1 = client.post(
        "/api/v1/equipment/import?format=json",
        files={"file": ("bad.json", bad_json)},
        headers=accounts["staff"],
    )
    assert r1.status_code == 200 and not r1.json()["valid"] and len(r1.json()["errors"]) == 3

    # Duplicate codes inside the same file
    dup_json = json.dumps([payload(code="SAME-1"), payload(code="SAME-1")]).encode()
    r2 = client.post(
        "/api/v1/equipment/import?format=json&dry_run=false",
        files={"file": ("dup.json", dup_json)},
        headers=accounts["staff"],
    )
    assert r2.status_code == 422 and r2.json()["details"][0]["row"] == 2

    # Archived equipment code cannot be imported again (unique constraint)
    item = create(client, accounts, code="ARCH-CODE")
    assert client.delete(f"/api/v1/equipment/{item['id']}", headers=accounts["staff"]).status_code == 200
    r3 = client.post(
        "/api/v1/equipment/import?format=json",
        files={"file": ("arch.json", json.dumps([payload(code="ARCH-CODE")]).encode())},
        headers=accounts["staff"],
    )
    assert r3.status_code == 200 and not r3.json()["valid"] and r3.json()["errors"][0]["row"] == 1

    # Invalid XML root and duplicate XML tags
    r4 = client.post(
        "/api/v1/equipment/import?format=xml",
        files={"file": ("bad.xml", b"<wrong><item><code/></item></wrong>")},
        headers=accounts["staff"],
    )
    assert r4.status_code == 422


def test_duplicate_reserved_equipment_resets_reserved_and_bulk_delete_atomic(client, accounts, db):
    eq1 = create(client, accounts, code="RES-1", quantity_total=5)
    eq2 = create(client, accounts, code="RES-2", quantity_total=5)
    ln, _ = loan(client, accounts, [(eq1, 2)])
    assert command(client, accounts, ln, "approve").status_code == 200

    # Duplicating an item with reserved stock must NOT copy quantity_reserved
    copy = client.post(f"/api/v1/equipment/{eq1['id']}/duplicate", headers=accounts["staff"])
    assert copy.status_code == 201
    assert copy.json()["quantity_reserved"] == 0
    assert copy.json()["quantity_available"] == 5

    # Bulk delete containing 1 reserved item and 1 free item must roll back BOTH atomically
    res = client.post(
        "/api/v1/equipment/bulk-delete",
        json={"ids": [eq2["id"], eq1["id"]]},
        headers=accounts["staff"],
    )
    assert res.status_code == 409
    assert client.get(f"/api/v1/equipment/{eq2['id']}", headers=accounts["staff"]).status_code == 200


def test_transparent_png_flattens_onto_white_not_black():
    """Transparent PNG with dark text must flatten onto white background for UI & OCR legibility."""
    img = Image.new("RGBA", (20, 20), (0, 0, 0, 0))  # fully transparent
    buf = BytesIO()
    img.save(buf, "PNG")
    converted = validate_image(buf.getvalue(), "image/png")
    assert converted.mode == "RGB"
    # Center pixel should be white (255, 255, 255), NOT pitch black (0, 0, 0)
    assert converted.getpixel((10, 10)) == (255, 255, 255)


def test_ocr_parse_handles_no_and_vietnamese_labels():
    """OCR code parser must skip filler words like 'No.', 'No:', 'thiết bị:' before the real code."""
    assert parse([{"text": "Arduino Uno R3"}, {"text": "Model: UNO-R3"}])["code_candidate"] == "UNO-R3"
    assert parse([{"text": "Oscilloscope"}, {"text": "Model No.: DS1054Z"}])["code_candidate"] == "DS1054Z"
    assert parse([{"text": "Multimeter"}, {"text": "Serial No: SN-2026-09"}])["code_candidate"] == "SN-2026-09"
    assert parse([{"text": "Cảm biến"}, {"text": "Mã thiết bị: EQ-0042"}])["code_candidate"] == "EQ-0042"
    assert parse([{"text": "Kit STM32"}, {"text": "S/N: STM32-F407"}])["code_candidate"] == "STM32-F407"


def test_loan_state_machine_all_invalid_transitions_and_archived_item(client, accounts, db):
    eq = create(client, accounts, code="SM-1", quantity_total=3)
    # 1. PENDING invalid transitions
    l_pend, _ = loan(client, accounts, [(eq, 1)])
    assert command(client, accounts, l_pend, "handover").status_code == 409
    assert command(client, accounts, l_pend, "return").status_code == 409
    # Passing due_at on non-approve action -> 422
    future = (datetime.now(UTC) + timedelta(days=5)).isoformat()
    assert command(client, accounts, l_pend, "reject", body={"reason": "x", "due_at": future}).status_code == 422
    # Whitespace-only reject reason -> 422
    assert command(client, accounts, l_pend, "reject", body={"reason": "   "}).status_code == 422

    # 2. REJECTED is terminal
    assert command(client, accounts, l_pend, "reject", body={"reason": "Hết hạn đăng ký"}).status_code == 200
    for act in ("approve", "handover", "return", "cancel", "reject"):
        assert command(client, accounts, l_pend, act).status_code == 409

    # 3. Approving a loan whose due_at passed: fails without new due_at, succeeds with new due_at
    l_exp, _ = loan(client, accounts, [(eq, 1)])
    row = db.get(Loan, l_exp["id"])
    row.requested_at = utcnow() - timedelta(days=5)
    row.due_at = utcnow() - timedelta(days=1)
    db.commit()
    assert command(client, accounts, l_exp, "approve").status_code == 409
    ok = command(client, accounts, l_exp, "approve", body={"due_at": future})
    assert ok.status_code == 200 and ok.json()["status"] == "APPROVED"
    # APPROVED invalid transitions
    assert command(client, accounts, l_exp, "return").status_code == 409
    assert command(client, accounts, l_exp, "reject", body={"reason": "no"}).status_code == 409

    # 4. Approving a loan referencing an archived equipment fails cleanly
    eq_arch = create(client, accounts, code="SM-ARCH", quantity_total=2)
    l_arch, _ = loan(client, accounts, [(eq_arch, 1)])
    assert client.delete(f"/api/v1/equipment/{eq_arch['id']}", headers=accounts["staff"]).status_code == 200
    assert command(client, accounts, l_arch, "approve").status_code == 409

    # 5. Creating a loan with duplicate equipment_id in items -> 422
    dup_body = {
        "due_at": future,
        "items": [
            {"equipment_id": eq["id"], "quantity": 1},
            {"equipment_id": eq["id"], "quantity": 1},
        ],
    }
    assert client.post("/api/v1/loans", json=dup_body, headers=accounts["student"]).status_code == 422


def test_overdue_and_returned_loans_dashboard_summary(client, accounts, db):
    eq = create(client, accounts, code="DASH-1", quantity_total=4)
    ln1, _ = loan(client, accounts, [(eq, 1)])
    assert command(client, accounts, ln1, "approve").status_code == 200
    assert command(client, accounts, ln1, "handover").status_code == 200
    loan_row = db.get(Loan, ln1["id"])
    loan_row.requested_at = utcnow() - timedelta(days=5)
    loan_row.due_at = utcnow() - timedelta(hours=2)
    db.commit()

    ln2, _ = loan(client, accounts, [(eq, 1)])
    assert command(client, accounts, ln2, "approve").status_code == 200
    assert command(client, accounts, ln2, "handover").status_code == 200
    assert command(client, accounts, ln2, "return").status_code == 200

    summary = client.get("/api/v1/dashboard/summary", headers=accounts["staff"]).json()
    assert summary["overdue_loans"] == 1
    assert summary["returned_loans"] == 1
    assert "confirmed_transactions" not in summary
    assert "transactions" not in client.get(f"/api/v1/loans/{ln2['id']}", headers=accounts["staff"]).json()


def test_admin_can_update_own_name_and_other_users_safely(client, accounts):
    # Admin updating own full_name must succeed (must not trigger SELF_LOCKOUT)
    r = client.patch(
        f"/api/v1/users/{accounts['admin_id']}",
        json={"full_name": "Quản trị viên chính"},
        headers=accounts["admin"],
    )
    assert r.status_code == 200 and r.json()["full_name"] == "Quản trị viên chính"
    # Self-deactivation must fail with 409
    assert (
        client.patch(
            f"/api/v1/users/{accounts['admin_id']}",
            json={"is_active": False},
            headers=accounts["admin"],
        ).status_code
        == 409
    )
    # Setting any user field to null -> 422
    assert (
        client.patch(
            f"/api/v1/users/{accounts['student_id']}",
            json={"full_name": None},
            headers=accounts["admin"],
        ).status_code
        == 422
    )


def test_student_self_registration_argon2_hash_and_security(client, db):
    raw_password = "my-student-password-2026"
    # Privilege escalation attempt (sending role='admin') must be rejected with 422
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "hacker@epu.vn",
                "student_code": "22810310999",
                "phone": "0912345678",
                "full_name": "Hacker",
                "password": raw_password,
                "role": "admin",
            },
        ).status_code
        == 422
    )
    # Missing student_code (MSV) or phone rejected with 422
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "nomsv@epu.vn",
                "phone": "0912345678",
                "full_name": "No MSV",
                "password": raw_password,
            },
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "nophone@epu.vn",
                "student_code": "22810310997",
                "full_name": "No Phone",
                "password": raw_password,
            },
        ).status_code
        == 422
    )
    # Invalid phone format rejected with 422
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "badphone@epu.vn",
                "student_code": "22810310996",
                "phone": "abc123",
                "full_name": "Bad Phone",
                "password": raw_password,
            },
        ).status_code
        == 422
    )
    # Short password (<12 chars) rejected with 422
    assert (
        client.post(
            "/api/v1/auth/register",
            json={
                "email": "short@epu.vn",
                "student_code": "22810310998",
                "phone": "0912345678",
                "full_name": "Short",
                "password": "short",
            },
        ).status_code
        == 422
    )
    # Valid student self-registration with MSV & phone (spaces/dots normalized)
    res = client.post(
        "/api/v1/auth/register",
        json={
            "email": "  New.Student@EPU.VN  ",
            "student_code": "  22810310001  ",
            "phone": " 0912-345.678 ",
            "full_name": "  Nguyễn Văn Sinh Viên  ",
            "password": raw_password,
        },
    )
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["user"]["role"] == "student"
    assert body["user"]["email"] == "new.student@epu.vn"
    assert body["user"]["student_code"] == "22810310001"
    assert body["user"]["phone"] == "0912345678"
    assert body["user"]["full_name"] == "Nguyễn Văn Sinh Viên"
    assert "password_hash" not in res.text

    # Verify password is stored hashed with Argon2id in PostgreSQL (never plaintext!)
    saved = db.get(User, body["user"]["id"])
    assert saved is not None
    assert saved.student_code == "22810310001"
    assert saved.phone == "0912345678"
    assert saved.password_hash.startswith("$argon2id$")
    assert raw_password not in saved.password_hash

    # Token works for student endpoints, denied for staff/admin endpoints
    auth = {"Authorization": f"Bearer {body['access_token']}"}
    me_data = client.get("/api/v1/auth/me", headers=auth).json()
    assert me_data["student_code"] == "22810310001" and me_data["phone"] == "0912345678"
    assert client.get("/api/v1/users", headers=auth).status_code == 403

    # Duplicate email -> 409 EMAIL_EXISTS
    dup = client.post(
        "/api/v1/auth/register",
        json={
            "email": "new.student@epu.vn",
            "student_code": "22810310002",
            "phone": "0988777666",
            "full_name": "Another",
            "password": raw_password,
        },
    )
    assert dup.status_code == 409 and dup.json()["code"] == "EMAIL_EXISTS"

    # Duplicate student_code (MSV) -> 409 STUDENT_CODE_EXISTS
    dup_msv = client.post(
        "/api/v1/auth/register",
        json={
            "email": "other.student@epu.vn",
            "student_code": "22810310001",
            "phone": "0988777666",
            "full_name": "Duplicate MSV",
            "password": raw_password,
        },
    )
    assert dup_msv.status_code == 409 and dup_msv.json()["code"] == "STUDENT_CODE_EXISTS"

    # Registered student can log in with the same password
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "new.student@epu.vn", "password": raw_password},
    )
    assert login.status_code == 200 and login.json()["user"]["phone"] == "0912345678"


def test_user_profile_update_password_change_and_avatar(client, accounts, db):
    # Register two students to test profile update + duplicate MSV check
    r1 = client.post(
        "/api/v1/auth/register",
        json={
            "email": "prof1@epu.vn",
            "student_code": "22810310101",
            "phone": "0911111111",
            "full_name": "Sinh viên Một",
            "password": "initial-password-1234",
        },
    )
    assert r1.status_code == 201, r1.text
    auth1 = {"Authorization": f"Bearer {r1.json()['access_token']}"}
    uid1 = r1.json()["user"]["id"]

    r2 = client.post(
        "/api/v1/auth/register",
        json={
            "email": "prof2@epu.vn",
            "student_code": "22810310102",
            "phone": "0922222222",
            "full_name": "Sinh viên Hai",
            "password": "initial-password-1234",
        },
    )
    assert r2.status_code == 201

    # 1. Update profile: full_name, phone, student_code
    upd = client.patch(
        "/api/v1/auth/me",
        json={"full_name": "Sinh viên Một (Đã sửa)", "phone": "+84911222333", "student_code": "22810310199"},
        headers=auth1,
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["full_name"] == "Sinh viên Một (Đã sửa)"
    assert upd.json()["phone"] == "+84911222333"
    assert upd.json()["student_code"] == "22810310199"

    # Cannot escalate role or modify email via PATCH /auth/me
    assert client.patch("/api/v1/auth/me", json={"role": "admin"}, headers=auth1).status_code == 422
    assert client.patch("/api/v1/auth/me", json={"email": "x@epu.vn"}, headers=auth1).status_code == 422
    # Cannot take another user's MSV
    assert (
        client.patch("/api/v1/auth/me", json={"student_code": "22810310102"}, headers=auth1).status_code
        == 409
    )

    # 2. Password change: wrong current -> 400, same -> 422, valid -> 200 + Argon2id
    assert (
        client.post(
            "/api/v1/auth/me/password",
            json={"current_password": "wrong-password", "new_password": "new-strong-password-99"},
            headers=auth1,
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/v1/auth/me/password",
            json={"current_password": "initial-password-1234", "new_password": "initial-password-1234"},
            headers=auth1,
        ).status_code
        == 422
    )
    ok_pw = client.post(
        "/api/v1/auth/me/password",
        json={"current_password": "initial-password-1234", "new_password": "new-strong-password-99"},
        headers=auth1,
    )
    assert ok_pw.status_code == 200
    assert ok_pw.json().get("access_token")
    # OWASP ASVS §3.3.3: old JWT issued before password change is immediately revoked
    assert client.get("/api/v1/auth/me", headers=auth1).status_code == 401
    auth1 = {"Authorization": f"Bearer {ok_pw.json()['access_token']}"}
    db.expire_all()
    saved_user = db.get(User, uid1)
    assert saved_user.password_hash.startswith("$argon2id$")
    assert "new-strong-password-99" not in saved_user.password_hash
    # Old password fails, new password succeeds
    assert (
        client.post(
            "/api/v1/auth/login", json={"email": "prof1@epu.vn", "password": "initial-password-1234"}
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/auth/login", json={"email": "prof1@epu.vn", "password": "new-strong-password-99"}
        ).status_code
        == 200
    )

    # 3. Avatar upload (transparent RGBA PNG -> white JPEG), authenticated GET, invalid MIME 422, DELETE
    assert client.get("/api/v1/auth/me/avatar").status_code == 401
    assert client.get("/api/v1/auth/me/avatar", headers=auth1).status_code == 404
    assert (
        client.post(
            "/api/v1/auth/me/avatar",
            files={"file": ("bad.png", b"not-a-png", "image/png")},
            headers=auth1,
        ).status_code
        == 422
    )
    rgba = Image.new("RGBA", (80, 80), (0, 0, 0, 0))
    buf = BytesIO()
    rgba.save(buf, "PNG")
    up = client.post(
        "/api/v1/auth/me/avatar",
        files={"file": ("avatar.png", buf.getvalue(), "image/png")},
        headers=auth1,
    )
    assert up.status_code == 200 and up.json()["avatar_path"]
    got = client.get("/api/v1/auth/me/avatar", headers=auth1)
    assert got.status_code == 200 and got.headers["content-type"] == "image/jpeg"
    img = Image.open(BytesIO(got.content))
    assert img.getpixel((40, 40))[0] > 240  # white flattened background

    removed = client.delete("/api/v1/auth/me/avatar", headers=auth1)
    assert removed.status_code == 200 and removed.json()["avatar_path"] is None
    assert client.get("/api/v1/auth/me/avatar", headers=auth1).status_code == 404


def test_equipment_types_list_excludes_archived(client, accounts):
    a = create(client, accounts, code="TYPE-A", product_type="Cảm biến")
    b = create(client, accounts, code="TYPE-B", product_type="Vi điều khiển")
    create(client, accounts, code="TYPE-C", product_type="Cảm biến")
    res = client.get("/api/v1/equipment/types", headers=accounts["student"])
    assert res.status_code == 200
    assert res.json()["items"] == ["Cảm biến", "Vi điều khiển"]
    # Archive TYPE-A (still have TYPE-C -> Cảm biến stays) and TYPE-B (Vi điều khiển removed)
    assert client.delete(f"/api/v1/equipment/{a['id']}", headers=accounts["staff"]).status_code == 200
    assert client.delete(f"/api/v1/equipment/{b['id']}", headers=accounts["staff"]).status_code == 200
    assert client.get("/api/v1/equipment/types", headers=accounts["staff"]).json()["items"] == [
        "Cảm biến"
    ]


def test_contact_support_workflow_and_rbac(client, accounts):
    # Student submits equipment issue report
    created = client.post(
        "/api/v1/contact",
        json={
            "category": "EQUIPMENT_ISSUE",
            "equipment_code": " eq-0001 ",
            "subject": "Cảm biến siêu âm mất tín hiệu",
            "message": "Chân Echo không phản hồi khi đo khoảng cách.",
        },
        headers=accounts["student"],
    )
    assert created.status_code == 201, created.text
    msg = created.json()
    assert msg["status"] == "OPEN"
    assert msg["equipment_code"] == "EQ-0001"
    assert msg["sender_email"] == "student@example.test"

    # Another student creates a message; first student must only see their own
    other_reg = client.post(
        "/api/v1/auth/register",
        json={
            "email": "contact.other@epu.vn",
            "student_code": "22810310999",
            "phone": "0933444555",
            "full_name": "Sinh viên Khác",
            "password": "other-student-password",
        },
    )
    assert other_reg.status_code == 201
    other_auth = {"Authorization": f"Bearer {other_reg.json()['access_token']}"}
    assert (
        client.post(
            "/api/v1/contact",
            json={
                "category": "GENERAL",
                "subject": "Hỏi lịch mở cửa phòng Lab",
                "message": "Chiều thứ 6 phòng Lab có mở cửa không ạ?",
            },
            headers=other_auth,
        ).status_code
        == 201
    )

    student_list = client.get("/api/v1/contact", headers=accounts["student"]).json()
    assert student_list["total"] == 1 and student_list["items"][0]["id"] == msg["id"]

    # Student cannot reply/update status
    assert (
        client.patch(
            f"/api/v1/contact/{msg['id']}",
            json={"status": "RESOLVED", "staff_reply": "Tự duyệt"},
            headers=accounts["student"],
        ).status_code
        == 403
    )

    # Staff sees all messages and filters by category
    staff_all = client.get("/api/v1/contact", headers=accounts["staff"]).json()
    assert staff_all["total"] == 2
    staff_issues = client.get(
        "/api/v1/contact?category=EQUIPMENT_ISSUE", headers=accounts["staff"]
    ).json()
    assert staff_issues["total"] == 1

    # Staff updates status to RESOLVED with reply
    updated = client.patch(
        f"/api/v1/contact/{msg['id']}",
        json={"status": "RESOLVED", "staff_reply": "Đã thay mới cảm biến tại tủ số 2."},
        headers=accounts["staff"],
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["status"] == "RESOLVED"
    assert body["staff_reply"] == "Đã thay mới cảm biến tại tủ số 2."
    assert body["handled_by_name"]
    assert body["resolved_at"] is not None


def test_loan_detail_student_info_and_export(client, accounts):
    eq = create(client, accounts, code="LOAN-EXP-1", price="250000.00")
    created_loan, _ = loan(client, accounts, [(eq, 2)])
    assert created_loan["student"]["email"] == "student@example.test"
    assert created_loan["student"]["full_name"]
    assert created_loan["items"][0]["unit_price"] == "250000.00"

    # Approve loan so approved_by_name is populated
    approved = command(client, accounts, created_loan, "approve")
    assert approved.status_code == 200
    assert approved.json()["approved_by_name"]

    # Student cannot export all loans -> 403
    assert client.get("/api/v1/loans/export?format=xlsx", headers=accounts["student"]).status_code == 403

    # Staff exports JSON and XLSX
    json_exp = client.get(
        "/api/v1/loans/export?format=json&status=APPROVED", headers=accounts["staff"]
    )
    assert json_exp.status_code == 200
    rows = json.loads(json_exp.content)
    assert len(rows) == 1 and rows[0]["code"] == created_loan["code"]

    xlsx_exp = client.get("/api/v1/loans/export?format=xlsx", headers=accounts["staff"])
    assert xlsx_exp.status_code == 200
    wb = load_workbook(BytesIO(xlsx_exp.content))
    ws = wb.active
    sheet_rows = list(ws.iter_rows(values_only=True))
    assert sheet_rows[0][0] == "Mã phiếu"
    assert sheet_rows[1][0] == created_loan["code"]
    assert "LOAN-EXP-1" in sheet_rows[1][6]
