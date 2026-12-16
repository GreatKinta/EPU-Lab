"""Real HTTP end-to-end smoke test. Adds one completed demo loan and verifies stock restoration."""

import json
import os
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import httpx
from dotenv import dotenv_values

root = Path(__file__).resolve().parents[1]
password = dotenv_values(root / ".env").get("DEMO_PASSWORD")
base = os.getenv("LABCHAIN_BASE_URL", "http://127.0.0.1:5173/api/v1")


def checked(response):
    response.raise_for_status()
    return response.json()


with httpx.Client(base_url=base, timeout=20) as client:
    assert checked(client.get("/health"))["status"] == "ok"
    tokens = {}
    for role in ["staff", "student"]:
        result = checked(
            client.post(
                "/auth/login",
                json={"email": f"{role}@labchain.local", "password": password},
            )
        )
        tokens[role] = {"Authorization": f"Bearer {result['access_token']}"}
    result = checked(client.get("/equipment?page_size=15", headers=tokens["student"]))
    assert result["total"] >= 30 and len(result["items"]) == 15
    item = next(x for x in result["items"] if x["quantity_available"] > 0)
    original = item["quantity_available"]
    loan = checked(
        client.post(
            "/loans",
            headers={**tokens["student"], "Idempotency-Key": str(uuid4())},
            json={
                "due_at": (datetime.now(UTC) + timedelta(days=3)).isoformat(),
                "items": [{"equipment_id": item["id"], "quantity": 1}],
            },
        )
    )
    path = f"/loans/{loan['id']}"
    checked(client.post(path + "/approve", headers=tokens["staff"]))
    reserved = checked(client.get(f"/equipment/{item['id']}", headers=tokens["staff"]))
    assert reserved["quantity_available"] == original - 1
    checked(client.post(path + "/handover", headers=tokens["staff"]))
    checked(client.post(path + "/return", headers=tokens["staff"]))
    assert client.post(path + "/return", headers=tokens["staff"]).status_code == 409
    restored = checked(client.get(f"/equipment/{item['id']}", headers=tokens["staff"]))
    assert restored["quantity_available"] == original
    summary = checked(client.get("/dashboard/summary", headers=tokens["staff"]))
    assert summary["returned_loans"] >= 1
    report = {
        "result": "PASS",
        "loan_id": loan["id"],
        "stock_restored": True,
        "frontend_proxy": True,
        "returned_loans": summary["returned_loans"],
    }
    (root / "docs" / "smoke-result.json").write_text(
        json.dumps(report, indent=2) + "\n"
    )
    print(json.dumps(report, indent=2))
