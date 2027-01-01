"""Private IoT workspaces. Records have a typed parent and immutable snapshots."""

import json
import re
from datetime import datetime, timedelta
from uuid import UUID, uuid4

import httpx
from fastapi import APIRouter, HTTPException
from sqlalchemy import DateTime, ForeignKey, String, delete, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, utcnow
from app.core.security import CurrentUser, Db
from app.modules.identity.models import User
from app.modules.inventory.models import Equipment
from app.modules.inventory.schemas import EquipmentOut

router = APIRouter(prefix="/lab", tags=["IoT"])


class LabRole(Base):
    __tablename__ = "lab_roles"
    account: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    role: Mapped[str] = mapped_column(String(16), primary_key=True)


class Record(Base):
    __tablename__ = "lab_records"
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    owner: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    parent: Mapped[UUID | None]
    kind: Mapped[str] = mapped_column(String(20))
    data: Mapped[dict] = mapped_column(JSONB)
    created: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


def check(ok, msg="Không có quyền truy cập", status=403):
    if not ok:
        raise HTTPException(status, msg)


def validate_project(content):
    def valid(ok):
        check(ok, "Kiểm tra dữ liệu mạch và mã nguồn", 422)

    valid(isinstance(content, dict))
    valid(
        all(
            isinstance(content.get(k), str) and len(content[k]) <= 4096
            for k in ("title", "code", "generated", "python")
        )
    )
    valid(content.get("mode") in ("Python", "Blockly"))
    valid(content["code"] == content["python" if content["mode"] == "Python" else "generated"])
    valid(type(content.get("lesson")) is int and 0 <= content["lesson"] < 18)
    valid(isinstance(content.get("nodes"), list) and len(content["nodes"]) <= 33)
    keys = set()
    for node in content["nodes"]:
        valid(
            isinstance(node, dict)
            and isinstance(node.get("id"), str)
            and re.fullmatch("[a-z][a-z0-9_]{0,20}", node["id"])
        )
        valid(node["id"] not in keys and node["id"] not in ("constructor", "prototype"))
        keys.add(node["id"])
        valid(
            isinstance(node["data"]["kind"], str)
            and re.fullmatch("[a-z][a-z0-9_]{0,20}", node["data"]["kind"])
        )
        valid(
            all(
                type(node["position"][k]) in (int, float) and abs(node["position"][k]) <= 100000
                for k in ("x", "y")
            )
        )
    valid(isinstance(content.get("inputs"), dict) and isinstance(content.get("pins"), dict))
    valid(set(content["inputs"]) <= keys and set(content["pins"]) <= keys)
    valid(all(type(v) is int and 0 <= v < 32 for v in content["pins"].values()))
    valid(all(type(v) in (int, float) for v in content["inputs"].values()))
    valid(isinstance(content.get("trace"), list) and len(content["trace"]) <= 60)
    valid(
        all(
            isinstance(sample, dict) and all(type(v) in (int, float) for v in sample.values())
            for sample in content["trace"]
        )
    )


def sim(path="", payload=None):
    try:
        res = httpx.request(
            "GET" if payload is None else "POST",
            "http://simulator:8080/" + path,
            json=payload,
            timeout=6,
            trust_env=False,
        )
        data = res.json()
        if res.status_code != 200:
            raise HTTPException(res.status_code, data["error"])
        return data
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Dịch vụ mô phỏng chưa sẵn sàng") from None


def roles(db, user):
    return [user.role] + list(
        db.scalars(
            select(LabRole.role).where(LabRole.account == user.id, LabRole.role != user.role)
        )
    )


@router.get("/roles")
def my_roles(db: Db, user: CurrentUser):
    return roles(db, user)


@router.get("/lessons")
def lessons(user: CurrentUser):
    return sim()


@router.get("/workspace")
def workspace(db: Db, user: CurrentUser):
    own = Record.owner == user.id
    ids = (
        list(db.scalars(select(Record.id).where(Record.kind == "class", own)))
        if user.active_role == "lecturer"
        else []
    )
    joined = (
        list(db.scalars(select(Record.parent).where(Record.kind == "member", own)))
        if user.active_role == "student"
        else []
    )
    result = {}
    for kind, where in {
        "project": own | Record.data["shares"].has_key(str(user.id)),
        "class": Record.id.in_(ids + joined),
        "task": Record.parent.in_(ids + joined),
    }.items():
        result[kind] = list(
            db.scalars(
                select(Record).where(Record.kind == kind, where).order_by(Record.created.desc())
            )
        )
    tasks = [r.id for r in result["task"]]
    result["submission"] = list(
        db.scalars(
            select(Record)
            .where(Record.kind == "submission", Record.parent.in_(tasks), True if ids else own)
            .order_by(Record.created.desc())
        )
    )
    result["members"] = [
        {"class_id": r.parent, "name": name, "id": r.owner}
        for r, name in db.execute(
            select(Record, User.full_name)
            .join(User, User.id == Record.owner)
            .where(Record.kind == "member", Record.parent.in_(ids))
        )
    ]
    return result


@router.get("/sessions")
def sessions(db: Db, user: CurrentUser):
    runs = db.scalars(
        select(Record)
        .where(
            Record.kind == "run",
            Record.owner == user.id,
            Record.created > utcnow() - timedelta(hours=4),
        )
        .order_by(Record.created.desc())
        .limit(15)
    )
    return [
        dict(id=r.id, title=r.data.get("title"), state=r.data.get("state"), at=r.data.get("at"))
        for r in runs
        if not r.data["stopped"]
    ]


@router.get("/versions/{project}")
def versions(project: UUID, db: Db, user: CurrentUser):
    return list(
        db.scalars(
            select(Record)
            .where(Record.kind == "version", Record.owner == user.id, Record.parent == project)
            .order_by(Record.created.desc())
            .limit(50)
        )
    )


@router.post("/{action}")
def action(action: str, d: dict, db: Db, user: CurrentUser):
    try:
        return process(action, d, db, user)
    except (KeyError, ValueError, TypeError, IndexError, AttributeError):
        raise HTTPException(422, "Dữ liệu không hợp lệ") from None


def process(action, d, db, user):
    check(len(json.dumps(d)) < 190000, "Dự án quá lớn", 413)
    uid = user.id
    role = user.active_role

    def get(kind, ident=None):
        row = db.scalar(
            select(Record)
            .where(Record.kind == kind, Record.id == UUID(ident or d["id"]))
            .with_for_update()
        )
        check(row, "Không tìm thấy", 404)
        return row

    def add(kind, data, parent=None):
        row = Record(kind=kind, data=data, owner=uid, parent=parent)
        db.add(row)
        db.flush()
        return row

    def person():
        u = db.scalar(select(User).where(User.email == d["email"].strip().lower(), User.is_active))
        check(u, "Không tìm thấy tài khoản", 404)
        return u

    if action == "materials":
        labels = d["labels"]
        check(
            isinstance(labels, list)
            and len(labels) <= 33
            and all(isinstance(v, str) for v in labels),
            "Danh sách linh kiện không hợp lệ",
            422,
        )
        # Only unambiguous model names may prefill a draft. Never reserve stock here.
        result = {}
        for label in set(labels):
            matches = db.scalars(
                select(Equipment)
                .where(Equipment.deleted_at.is_(None), Equipment.name == label)
                .limit(2)
            ).all()
            if len(matches) == 1:
                result[label] = EquipmentOut.model_validate(matches[0])
        return result
    if action == "roles":
        check(role == "admin")
        u = person()
        if "roles" in d:
            check(u.id != uid and set(d["roles"]) <= {"admin", "lecturer", "staff", "student"})
            db.execute(delete(LabRole).where(LabRole.account == u.id))
            for r in set(d["roles"]) - {u.role}:
                db.add(LabRole(account=u.id, role=r))
            db.flush()
        return dict(base=u.role, roles=roles(db, u))
    if action == "run":
        check(isinstance(d["code"], str) and len(d["code"]) <= 4096, "Kiểm tra mã", 422)
        return add(
            "run",
            {
                "code": d["code"],
                "parts": d.get("parts", {}),
                "stopped": False,
                "title": str(d.get("title", "IoT"))[:120],
            },
        )
    if action in ("tick", "stop", "command"):
        run = get("run")
        check(run.owner == uid and not run.data["stopped"])
        if action == "stop":
            run.data = {"stopped": True}
            return True
        if action == "command":
            check(
                run.data.get("at")
                and (utcnow() - datetime.fromisoformat(run.data["at"])).total_seconds() < 6,
                "Không có tín hiệu mới",
                409,
            )
            run.data = dict(
                run.data,
                pending={d["key"]: bool(d["value"])} if d["key"] in ("mute", "armed") else {},
            )
            return True
        command = dict(d["command"], **run.data.get("pending", {}))
        check(
            set(command) <= {"mute", "armed"} and len(d["inputs"]) <= 40,
            "Tín hiệu không hợp lệ",
            422,
        )
        result = sim(
            "tick",
            dict(
                run=str(run.id),
                code=run.data["code"],
                parts=run.data.get("parts", {}),
                inputs=d["inputs"],
                command=command,
            ),
        )
        run.data = dict(run.data, pending={}, state=result, at=utcnow().isoformat())
        return result
    if action == "save":
        content = d["project"]
        validate_project(content)
        if not d.get("id"):
            return add("project", dict(content=content, rev=1, shares={}))
        p = get("project")
        check(p.owner == uid)
        check(p.data["rev"] == d["rev"], "Xung đột phiên bản. Hãy lưu thành bản sao.", 409)
        add("version", p.data, p.id)
        p.data = dict(p.data, content=content, rev=d["rev"] + 1)
        return p
    if action == "share":
        p = get("project")
        check(p.owner == uid)
        shares = p.data["shares"].copy()
        key = str(person().id)
        if d["grant"]:
            shares[key] = True
        else:
            shares.pop(key, None)
        p.data = dict(p.data, shares=shares)
        return True
    if action == "class":
        check(role == "lecturer")
        return add("class", dict(title=str(d["title"])[:160]))
    if action in ("member", "task"):
        c = get("class")
        check(c.owner == uid and role == "lecturer")
        if action == "member":
            u = person()
            check(u.id != uid and "student" in roles(db, u))
            if not db.scalar(
                select(Record).where(
                    Record.kind == "member", Record.owner == u.id, Record.parent == c.id
                )
            ):
                db.add(Record(kind="member", owner=u.id, parent=c.id, data={}))
            return True
        check(
            type(d["lesson"]) is int
            and isinstance(d["title"], str)
            and 0 <= d["lesson"] < 18
            and datetime.fromisoformat(d["due"]) > utcnow(),
            "Kiểm tra hạn nộp",
            422,
        )
        return add("task", dict(title=d["title"], lesson=d["lesson"], due=d["due"]), c.id)
    if action == "submit":
        task = get("task")
        check(
            role == "student"
            and task.owner != uid
            and db.scalar(
                select(Record).where(
                    Record.kind == "member", Record.owner == uid, Record.parent == task.parent
                )
            )
        )
        check(utcnow() <= datetime.fromisoformat(task.data["due"]), "Đã hết hạn nộp", 409)
        project = d["project"]
        validate_project(project)
        check(project["lesson"] == task.data["lesson"], "Chọn đúng bài thực hành", 422)
        result = sim("grade", dict(project=project, lesson=task.data["lesson"]))
        return add(
            "submission",
            dict(project=project, name=user.full_name, result=result, history=[]),
            task.id,
        )
    if action == "review":
        sub = get("submission")
        check(role == "lecturer" and get("task", str(sub.parent)).owner == uid)
        check(0 <= d["score"] <= 100 and d["note"].strip(), "Nhập điểm và nhận xét", 422)
        sub.data = dict(
            sub.data,
            history=sub.data["history"]
            + [dict(note=d["note"], score=d["score"], at=utcnow().isoformat(), by=str(uid))],
        )
        return True
    raise HTTPException(404)
