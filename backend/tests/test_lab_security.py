"""Isolated security acceptance cases for the EPU Lab workflows."""

from uuid import UUID

from sqlalchemy import select

from app.core.security import CSRF_COOKIE_NAME
from app.lab import Record
from app.modules.audit.models import AuditLog


def test_device_revocation_survives_rotation_without_closing_other_device(client, accounts):
    def login():
        r = client.post(
            "/api/v1/auth/login",
            json={"email": "student@example.test", "password": "test-password-12345"},
        )
        assert r.status_code == 200
        return {"Authorization": "Bearer " + r.json()["access_token"]}

    def refresh():
        return client.post(
            "/api/v1/auth/refresh", headers={"X-CSRF-Token": client.cookies.get(CSRF_COOKIE_NAME)}
        )

    device_a = login()
    device_b = login()
    sessions = client.get("/api/v1/auth/sessions", headers=device_b).json()
    sid = next(s["id"] for s in sessions if s["is_current"])
    r = refresh()
    assert r.status_code == 200
    current_b = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert client.get("/api/v1/auth/me", headers=device_b).status_code == 200
    assert client.delete("/api/v1/auth/sessions/" + sid, headers=device_a).status_code == 200
    for headers in (device_b, current_b):
        assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    assert refresh().status_code == 401
    assert client.get("/api/v1/auth/me", headers=device_a).status_code == 200


def test_single_logout(client, accounts):
    r = client.post(
        "/api/v1/auth/login",
        json={"email": "student@example.test", "password": "test-password-12345"},
    )
    access = {"Authorization": "Bearer " + r.json()["access_token"]}
    assert (
        client.post(
            "/api/v1/auth/logout", headers={"X-CSRF-Token": client.cookies.get(CSRF_COOKIE_NAME)}
        ).status_code
        == 200
    )
    assert client.get("/api/v1/auth/me", headers=access).status_code == 401
    assert client.get("/api/v1/auth/me", headers=accounts["student"]).status_code == 200


def test_sharing_and_security_center(client, accounts, db):
    def call(who, op, **data):
        return client.post("/api/v1/lab/" + op, headers=accounts[who], json=data)

    def workspace():
        return client.get("/api/v1/lab/workspace", headers=accounts["staff"]).json()["project"]

    code = "led=11"
    project = dict(
        title="Farm",
        mode="Python",
        code=code,
        generated=code,
        python=code,
        lesson=0,
        inputs={},
        pins={},
        trace=[],
        nodes=[dict(id="board", data={"kind": "board"}, position={"x": 1, "y": 1})],
    )
    saved = call("student", "save", project=project)
    assert saved.status_code == 200, saved.text
    pid = saved.json()["id"]
    body = dict(id=pid, email="staff@example.test", grant=True, hours=1)
    assert not workspace()
    assert call("student", "share", **body).status_code == 200
    assert call("student", "recipients", id=pid).json()[0]["active"]
    assert "shares" not in workspace()[0]["data"]
    assert call("staff", "open_shared", id=pid).json()["code"] == code
    assert call("staff", "save", id=pid, project=project, rev=1).status_code == 403
    assert call("staff", "recipients", id=pid).status_code == 403
    row = db.get(Record, UUID(pid))
    assert row.data["rev"] == 1
    row.data = dict(row.data, shares={str(accounts["staff_id"]): 1})
    db.commit()
    assert not workspace()
    assert call("staff", "open_shared", id=pid).status_code == 403
    assert call("student", "share", **body).status_code == 200
    assert (
        call(
            "student", "share", id=pid, recipient=str(accounts["staff_id"]), grant=False
        ).status_code
        == 200
    )
    assert not workspace()
    assert call("staff", "open_shared", id=pid).status_code == 403
    run = call("student", "run", code=code).json()["id"]
    assert call("staff", "command", id=run, key="armed", value=False).status_code == 403
    assert call("student", "stop", id=run).status_code == 200
    assert call("student", "command", id=run, key="armed", value=True).status_code == 403
    admin = accounts["admin"]
    events = client.get("/api/v1/security/audit?scope=lab", headers=admin).json()["items"]
    assert len(events) == 12
    assert code not in str(events)
    assert {"SimulationStarted", "SimulationStopped", "ProjectShareRevoked", "LabAccessDenied"} <= {
        e["action"] for e in events
    }
    alert = next(e for e in events if e["action"] == "LabAccessDenied")
    summary = client.get("/api/v1/security/overview", headers=admin).json()
    assert summary["lab_denials"] == 6 and summary["audit_chain"]["valid"]
    assert len(summary["timeline"]) == 12 and sum(b["lab"] for b in summary["timeline"]) == len(
        events
    )
    url = "/api/v1/security/alerts/" + alert["id"]
    assert (
        client.post(url, json={"status": "investigating"}, headers=accounts["student"]).status_code
        == 403
    )
    for state in ["investigating", "resolved"]:
        assert client.post(url, json={"status": state}, headers=admin).status_code == 200
        assert client.post(url, json={"status": state}, headers=admin).status_code == 409
        rows = client.get("/api/v1/security/audit?scope=alerts", headers=admin).json()["items"]
        assert next(e for e in rows if e["id"] == alert["id"])["incident"]["status"] == state
    assert (
        db.scalar(select(AuditLog).where(AuditLog.id == UUID(alert["id"]))).entry_hash
        == alert["entry_hash"]
    )
    assert client.get("/api/v1/security/audit/verify", headers=admin).json()["valid"]
