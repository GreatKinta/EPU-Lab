"""Run inside isolated compose backend after migration, with simulator running."""

from datetime import timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.db import SessionLocal, get_db, utcnow
from app.main import app
from app.modules.identity.models import User
from tests.session_helpers import session_headers


def smoke():
    with SessionLocal() as db:
        app.dependency_overrides[get_db] = lambda: db
        client = TestClient(app)
        accounts = []
        for role in ["admin", "staff", "student", "student", "staff"]:
            u = User(
                email=f"{uuid4()}@example.org",
                role=role,
                full_name="Demo",
                password_hash="disabled",
            )
            db.add(u)
            accounts.append(u)
        db.flush()

        auth = [session_headers(db, u) for u in accounts]

        def call(i, path, body=None, status=200):
            headers = dict(auth[i])
            if i in (1, 4):
                headers["X-Lab-Role"] = "lecturer"
            r = client.request(
                "GET" if body is None else "POST", "/api/v1/lab/" + path, headers=headers, json=body
            )
            assert r.status_code == status, (path, r.status_code, r.text[:200])
            return r.json()

        call(0, "roles", dict(email=accounts[1].email, roles=["lecturer"]))
        call(0, "roles", dict(email=accounts[4].email, roles=["lecturer"]))
        assert "ESP32 DevKit" in call(2, "materials", dict(labels=["ESP32 DevKit"]))
        assert not call(2, "materials", dict(labels=["not-a-device"]))
        call(3, "class", dict(title="No rights"), 403)
        c = call(1, "class", dict(title="Lab"))
        call(1, "member", dict(id=c["id"], email=accounts[2].email))
        t = call(
            1,
            "task",
            dict(
                id=c["id"], lesson=2, title="LED", due=(utcnow() + timedelta(hours=1)).isoformat()
            ),
        )
        lesson = call(2, "lessons")[2]
        signals = lesson["inputs"] + lesson["outputs"]
        p = dict(
            title="IoT",
            mode="Python",
            generated=lesson["code"],
            python=lesson["code"],
            inputs={"distance": 25},
            trace=[],
            lesson=2,
            nodes=[
                dict(id=k, data={"kind": k}, position={"x": 0, "y": 1}) for k in ["board"] + signals
            ],
            pins={k: i for i, k in enumerate(signals)},
            code=lesson["code"],
        )
        r = call(2, "run", dict(code=lesson["code"]))
        for distance, mute, want in [(8, 0, True), (8, 1, False), (10, 0, False), (25, 0, False)]:
            d = dict(id=r["id"], inputs=dict(distance=distance), command=dict(mute=mute))
            assert call(2, "tick", d)["buzzer"] == want
        call(3, "tick", d, 403)
        call(3, "command", dict(id=r["id"], key="mute", value=True), 403)
        call(2, "command", dict(id=r["id"], key="mute", value=True))
        assert not call(2, "tick", dict(d, inputs={"distance": 8}))["buzzer"]
        assert call(2, "sessions")[0]["state"]["mute"]
        assert not call(3, "sessions")
        call(2, "stop", d)
        call(2, "tick", d, 403)
        a = call(2, "save", dict(project=p))
        call(2, "share", dict(id=a["id"], email=accounts[3].email, grant=True))
        assert call(3, "workspace")["project"]
        call(2, "share", dict(id=a["id"], email=accounts[3].email, grant=False))
        assert not call(3, "workspace")["project"]
        sub = call(2, "submit", dict(id=t["id"], project=p))
        assert sub["data"]["result"]["score"] == 100
        call(3, "submit", dict(id=t["id"], project=p), 403)
        p["python"] = p["code"] = "led=0"
        call(2, "save", dict(id=a["id"], rev=1, project=p))
        call(2, "save", dict(id=a["id"], rev=1, project=p), 409)
        call(4, "review", dict(id=sub["id"], score=50, note="Wrong class"), 403)
        call(1, "review", dict(id=sub["id"], score=98, note="OK"))
        assert call(2, "workspace")["submission"][0]["data"]["project"]["code"] == lesson["code"]
        assert not call(3, "workspace")["submission"]
        print("IoT smoke OK")


if __name__ == "__main__":
    smoke()
