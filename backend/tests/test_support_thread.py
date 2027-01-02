from sqlalchemy import select

from app.lab import LabRole
from app.modules.audit.models import AuditLog


def test_ticket_conversation(client, accounts, db):
    student, staff, admin = (accounts[k] for k in ("student", "staff", "admin"))
    ticket = client.post(
        "/api/v1/contact",
        headers=student,
        json={"subject": "Private subject", "message": "Private opening message"},
    ).json()
    url = "/api/v1/contact/" + ticket["id"]
    thread = url + "/thread"
    assert client.get(thread, headers=staff).json()["replies"] == []
    assert client.post(thread, headers=student, json={"body": "  "}).status_code == 422
    assert (
        client.post(thread, headers=student, json={"body": "note", "support": True}).status_code
        == 422
    )
    for auth, body in [
        (staff, "Private response"),
        (student, "  Private question  "),
        (admin, "Private answer"),
    ]:
        assert client.post(thread, headers=auth, json={"body": body}).status_code == 201
    result = client.get(thread, headers=student).json()
    assert result["ticket"]["status"] == "IN_PROGRESS"
    assert result["ticket"]["staff_reply"] == "Private answer"
    assert [r["mine"] for r in result["replies"]] == [False, True, False]
    assert [r["support"] for r in result["replies"]] == [True, False, True]
    assert result["replies"][1]["body"] == "Private question"
    first = result["replies"][1]["id"]
    assert len(client.get(thread, params={"before": first}, headers=staff).json()["replies"]) == 1
    assert client.patch(url, headers=staff, json={"status": "RESOLVED"}).status_code == 200
    for auth in [student, staff]:
        assert client.post(thread, headers=auth, json={"body": "closed"}).status_code == 409
    assert client.patch(url, headers=staff, json={"status": "IN_PROGRESS"}).status_code == 200
    assert (
        client.post(thread, headers=student, json={"body": "Private followup"}).status_code == 201
    )
    for log in db.scalars(select(AuditLog).where(AuditLog.entity_type == "contact")):
        assert "Private" not in str([log.before_json, log.after_json])


def test_support_uses_active_role(client, accounts, db):
    ticket = client.post(
        "/api/v1/contact",
        headers=accounts["student"],
        json={"subject": "Support", "message": "Help needed"},
    ).json()
    path = "/api/v1/contact/" + ticket["id"] + "/thread"
    for role in ["student", "lecturer"]:
        db.add(LabRole(account=accounts["staff_id"], role=role))
        db.commit()
        other = {**accounts["staff"], "X-Lab-Role": role}
        assert client.get("/api/v1/contact", headers=other).json()["total"] == 0
        assert client.get(path, headers=other).status_code == 404
        assert client.post(path, headers=other, json={"body": "note"}).status_code == 404
    assert client.get(path, headers=accounts["staff"]).status_code == 200
